#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const { execFileSync, spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_BASE = path.join(ROOT_DIR, 'resources', 'libmpv');

// only these targets, reject anything else
const PLATFORMS = { win: 'win', win32: 'win', mac: 'mac', darwin: 'mac', linux: 'linux' };
const ARCHS = { x64: 'x64', arm64: 'arm64' };

// build tools from fixed system dirs, never from PATH
const TOOL_DIRS = process.platform === 'win32'
	? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')]
	: ['/usr/bin', '/bin', '/usr/sbin', '/sbin', '/usr/local/bin', '/opt/homebrew/bin', '/opt/local/bin'];

function tool(name) {
	const file = process.platform === 'win32' ? `${name}.exe` : name;
	for (const dir of TOOL_DIRS) {
		const candidate = path.join(dir, file);
		if (fs.existsSync(candidate)) return candidate;
	}
	throw new Error(`${name} was not found in the system tool folders (${TOOL_DIRS.join(', ')}).`);
}

// ELECTRON_LIBMPV_PATH if it points at a real file
function libmpvOverride(extensions) {
	const value = process.env.ELECTRON_LIBMPV_PATH;
	if (!value) return null;
	const file = path.resolve(value);
	if (!extensions.some(ext => file.toLowerCase().endsWith(ext))) return null;
	return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

function parseArgs(argv) {
	const args = {
		platform: null,
		arch: null,
		force: false,
	};
	for (let i = 2; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--platform' && argv[i + 1]) {
			args.platform = argv[++i];
		} else if (arg.startsWith('--platform=')) {
			args.platform = arg.slice('--platform='.length);
		} else if (arg === '--arch' && argv[i + 1]) {
			args.arch = argv[++i];
		} else if (arg.startsWith('--arch=')) {
			args.arch = arg.slice('--arch='.length);
		} else if (arg === '--force' || arg === '-f') {
			args.force = true;
		}
	}

	const platform = PLATFORMS[args.platform || process.platform] || (args.platform ? null : 'linux');
	const arch = ARCHS[args.arch || process.arch];
	if (!platform) throw new Error(`Unsupported platform: ${args.platform}`);
	if (!arch) throw new Error(`Unsupported architecture: ${args.arch || process.arch}`);
	return { platform, arch, force: args.force };
}

function log(msg) {
	console.log(`[bundle-libmpv] ${msg}`);
}

function ensureDir(dir) {
	fs.mkdirSync(dir, { recursive: true });
}

function cleanDir(dir) {
	fs.rmSync(dir, { recursive: true, force: true });
	fs.mkdirSync(dir, { recursive: true });
}

function httpsGetJson(url) {
	return new Promise((resolve, reject) => {
		const headers = {
			'User-Agent': 'stremio-premium-libmpv-bundler',
			Accept: 'application/vnd.github+json',
		};
		const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
		if (token) {
			headers.Authorization = `Bearer ${token}`;
		}
		https
			.get(url, { headers }, (res) => {
				if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
					res.resume();
					return resolve(httpsGetJson(res.headers.location));
				}
				if (res.statusCode !== 200) {
					let body = '';
					res.on('data', (c) => (body += c));
					res.on('end', () => reject(new Error(`HTTP ${res.statusCode} for ${url}: ${body.slice(0, 300)}`)));
					return;
				}
				let data = '';
				res.setEncoding('utf8');
				res.on('data', (chunk) => (data += chunk));
				res.on('end', () => {
					try {
						resolve(JSON.parse(data));
					} catch (err) {
						reject(err);
					}
				});
			})
			.on('error', reject);
	});
}

function downloadFile(url, destPath) {
	return new Promise((resolve, reject) => {
		const headers = {
			'User-Agent': 'stremio-premium-libmpv-bundler',
		};
		const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
		if (token && url.includes('api.github.com')) {
			headers.Authorization = `Bearer ${token}`;
		}
		https
			.get(url, { headers }, (res) => {
				if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
					res.resume();
					return resolve(downloadFile(res.headers.location, destPath));
				}
				if (res.statusCode !== 200) {
					res.resume();
					return reject(new Error(`Download failed with HTTP ${res.statusCode} for ${url}`));
				}
				const out = fs.createWriteStream(destPath);
				res.pipe(out);
				out.on('finish', () => out.close(() => resolve(destPath)));
				out.on('error', (err) => {
					out.close(() => reject(err));
				});
			})
			.on('error', reject);
	});
}

function findFileRecursive(dir, predicate) {
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	for (const entry of entries) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			const found = findFileRecursive(full, predicate);
			if (found) return found;
		} else if (predicate(entry.name, full)) {
			return full;
		}
	}
	return null;
}

function extract7z(archivePath, outDir) {
	const sevenZipCandidates = [
		'C:\\Program Files\\7-Zip\\7z.exe',
		'C:\\Program Files (x86)\\7-Zip\\7z.exe',
	];

	for (const bin of sevenZipCandidates) {
		const res = spawnSync(bin, ['x', '-y', `-o${outDir}`, archivePath], {
			stdio: 'pipe',
			encoding: 'utf8',
		});
		if (!res.error && res.status === 0) {
			return;
		}
	}

	// Fallback: modern Windows bsdtar supports .7z archives via libarchive
	const tarRes = spawnSync(tool('tar'), ['-xf', archivePath, '-C', outDir], {
		stdio: 'pipe',
		encoding: 'utf8',
	});
	if (!tarRes.error && tarRes.status === 0) {
		return;
	}

	throw new Error(
		`Failed to extract ${archivePath}. Install 7-Zip (7z) or ensure tar with 7z support is on PATH.\n` +
		`tar stderr: ${tarRes.stderr || tarRes.error?.message || 'unknown'}`
	);
}

async function bundleWindows(arch, force) {
	const outDir = path.join(OUTPUT_BASE, `win-${arch}`);
	const outDll = path.join(outDir, 'libmpv-2.dll');

	if (!force && fs.existsSync(outDll) && fs.statSync(outDll).size > 0) {
		log(`Windows libmpv-2.dll already bundled at ${outDll} (use --force to re-download).`);
		return;
	}

	// Allow local override via ELECTRON_LIBMPV_PATH if set
	const override = libmpvOverride(['.dll']);
	if (override) {
		cleanDir(outDir);
		fs.copyFileSync(override, outDll);
		log(`Copied libmpv-2.dll from ELECTRON_LIBMPV_PATH to ${outDll}`);
		return;
	}

	log(`Fetching recent zhongfly/mpv-winbuild releases for Windows (${arch})...`);
	const releases = await httpsGetJson('https://api.github.com/repos/zhongfly/mpv-winbuild/releases?per_page=10');
	const list = Array.isArray(releases) ? releases : [];

	let pattern;
	if (arch === 'x64') {
		// Prefer standard x86_64 build (not -v3-) for maximum CPU compatibility
		pattern = /^mpv-dev-x86_64-(?!v3-).+\.7z$/i;
	} else if (arch === 'arm64') {
		pattern = /^mpv-dev-aarch64-.+\.7z$/i;
	} else {
		throw new Error(`Unsupported Windows architecture for libmpv: ${arch}`);
	}

	// The newest release sometimes goes up with files still missing, so take the
	// newest one that has the build we need.
	let asset;
	for (const release of list) {
		asset = (Array.isArray(release.assets) ? release.assets : []).find((a) => pattern.test(a.name));
		if (asset) {
			if (release !== list[0]) log(`Latest release has no ${arch} build yet, using ${release.tag_name}.`);
			break;
		}
	}
	if (!asset) {
		const names = (list[0]?.assets || []).map((a) => a.name).join(', ');
		throw new Error(`Could not find matching mpv-dev .7z asset for win-${arch}. Available: ${names}`);
	}

	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stremio-libmpv-win-'));
	try {
		const archivePath = path.join(tmpDir, asset.name);
		log(`Downloading ${asset.name} (${(asset.size / (1024 * 1024)).toFixed(1)} MB)...`);
		await downloadFile(asset.browser_download_url, archivePath);

		const extractDir = path.join(tmpDir, 'extracted');
		ensureDir(extractDir);
		log(`Extracting ${asset.name}...`);
		extract7z(archivePath, extractDir);

		const dllPath = findFileRecursive(extractDir, (name) => /^(lib)?mpv-2\.dll$/i.test(name));
		if (!dllPath) {
			throw new Error(`libmpv-2.dll was not found inside ${asset.name}`);
		}

		cleanDir(outDir);
		fs.copyFileSync(dllPath, outDll);
		log(`Bundled ${outDll} (${(fs.statSync(outDll).size / (1024 * 1024)).toFixed(1)} MB)`);
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
}

function getMachOArchs(filePath) {
	try {
		const out = execFileSync(tool('lipo'), ['-archs', filePath], { encoding: 'utf8' }).trim();
		return out.split(/\s+/).filter(Boolean);
	} catch {
		return [];
	}
}

function getMachORpaths(filePath) {
	const rpaths = [];
	try {
		const out = execFileSync(tool('otool'), ['-l', filePath], { encoding: 'utf8' });
		const lines = out.split('\n');
		for (let i = 0; i < lines.length; i++) {
			if (lines[i].includes('cmd LC_RPATH')) {
				for (let j = i + 1; j < Math.min(i + 6, lines.length); j++) {
					const path = otoolValue(lines[j], 'path', ' (offset');
					if (path) {
						rpaths.push(path);
						break;
					}
				}
			}
		}
	} catch {
		// ignore
	}
	return rpaths;
}

// "  path @loader_path/x (offset 12)" -> "@loader_path/x". Plain string search, otool
// output can be long and a lazy regex on it backtracks a lot.
function otoolValue(line, key, suffix) {
	let rest = line.trim();
	if (key) {
		if (!rest.startsWith(key) || !/\s/.test(rest.charAt(key.length))) return null;
		rest = rest.slice(key.length).trim();
	}
	const end = rest.indexOf(suffix.trim());
	if (end <= 0) return null;
	const value = rest.slice(0, end).trim();
	return value || null;
}

function getMachODeps(filePath) {
	const out = execFileSync(tool('otool'), ['-L', filePath], { encoding: 'utf8' });
	const lines = out.split('\n').slice(1); // skip header line
	const deps = [];
	for (const line of lines) {
		const dep = /^\s/.test(line) ? otoolValue(line, '', ' (compatibility version') : null;
		if (dep) {
			deps.push(dep);
		}
	}
	return deps;
}

function isMacSystemLib(depPath) {
	return (
		depPath.startsWith('/usr/lib/') ||
		depPath.startsWith('/System/Library/') ||
		depPath.startsWith('/System/iOSSupport/')
	);
}

function resolveMacDepPath(depRef, parentSourcePath, searchPrefixes) {
	if (depRef.startsWith('/') && fs.existsSync(depRef)) {
		return depRef;
	}
	const parentDir = path.dirname(parentSourcePath);
	if (depRef.startsWith('@loader_path/')) {
		const candidate = path.resolve(parentDir, depRef.slice('@loader_path/'.length));
		if (fs.existsSync(candidate)) return candidate;
	}
	if (depRef.startsWith('@rpath/')) {
		const rel = depRef.slice('@rpath/'.length);
		const rpaths = getMachORpaths(parentSourcePath);
		for (const rp of rpaths) {
			const expanded = rp
				.replace(/^@loader_path/, parentDir)
				.replace(/^@executable_path/, parentDir);
			const candidate = path.resolve(expanded, rel);
			if (fs.existsSync(candidate)) return candidate;
		}
		// Fallback: search parent dir and package manager lib dirs (Homebrew, MacPorts)
		const base = path.basename(rel);
		const fallbacks = [
			path.join(parentDir, rel),
			path.join(parentDir, base),
			...searchPrefixes.map((p) => path.join(p, 'lib', base)),
		];
		for (const f of fallbacks) {
			if (fs.existsSync(f)) return f;
		}
	}
	const base = path.basename(depRef);
	const siblingCandidate = path.join(parentDir, base);
	if (fs.existsSync(siblingCandidate)) {
		return siblingCandidate;
	}
	for (const prefix of searchPrefixes) {
		const candidate = path.join(prefix, 'lib', base);
		if (fs.existsSync(candidate)) return candidate;
	}
	return null;
}

function bundleMac(arch, force) {
	const outDir = path.join(OUTPUT_BASE, `mac-${arch}`);
	const outLib = path.join(outDir, 'libmpv.2.dylib');

	if (!force && fs.existsSync(outLib) && fs.statSync(outLib).size > 0) {
		log(`macOS libmpv already bundled at ${outDir} (use --force to re-bundle).`);
		return;
	}

	const searchPrefixes = [];
	try {
		const brewPrefix = execFileSync(tool('brew'), ['--prefix'], { encoding: 'utf8' }).trim();
		if (brewPrefix) searchPrefixes.push(brewPrefix);
	} catch {
		// brew not on PATH
	}
	for (const p of ['/opt/homebrew', '/usr/local', '/opt/local']) {
		if (!searchPrefixes.includes(p) && fs.existsSync(p)) {
			searchPrefixes.push(p);
		}
	}

	const candidates = [];
	const override = libmpvOverride(['.dylib']);
	if (override) {
		candidates.push(override);
	}
	try {
		const pkgLibDir = execFileSync(tool('pkg-config'), ['--variable=libdir', 'mpv'], { encoding: 'utf8' }).trim();
		if (pkgLibDir) {
			candidates.push(path.join(pkgLibDir, 'libmpv.2.dylib'));
		}
	} catch {
		// pkg-config not installed or mpv.pc not found
	}
	try {
		const mpvPrefix = execFileSync(tool('brew'), ['--prefix', 'mpv'], { encoding: 'utf8' }).trim();
		if (mpvPrefix) {
			candidates.push(path.join(mpvPrefix, 'lib', 'libmpv.2.dylib'));
		}
	} catch {
		// ignore
	}
	for (const prefix of searchPrefixes) {
		candidates.push(path.join(prefix, 'lib', 'libmpv.2.dylib'));
	}

	const sourceLib = candidates.find((p) => p && fs.existsSync(p));
	if (!sourceLib) {
		throw new Error(
			'Could not locate libmpv.2.dylib on macOS. Install mpv via `brew install mpv` or MacPorts (`sudo port install mpv +libmpv`), or set ELECTRON_LIBMPV_PATH.'
		);
	}

	const expectedArch = arch === 'x64' ? 'x86_64' : arch;
	const archs = getMachOArchs(sourceLib);
	if (archs.length > 0 && !archs.includes(expectedArch)) {
		throw new Error(
			`Architecture mismatch: ${sourceLib} has [${archs.join(', ')}], expected ${expectedArch} (for mac-${arch}).`
		);
	}

	log(`Bundling macOS libmpv (${expectedArch}) from ${sourceLib}...`);
	cleanDir(outDir);

	// Map from destination basename -> original source path (real path)
	const copied = new Map();
	const queue = [];

	function enqueueLib(srcPath, destName) {
		if (copied.has(destName)) return;
		const realSrc = fs.realpathSync(srcPath);
		const destPath = path.join(outDir, destName);
		fs.copyFileSync(realSrc, destPath);
		// system libs are read-only, make the copies writable so we can patch them
		fs.chmodSync(destPath, fs.statSync(destPath).mode | 0o200);
		copied.set(destName, realSrc);
		queue.push({ destName, destPath, realSrc });
	}

	enqueueLib(sourceLib, 'libmpv.2.dylib');

	while (queue.length > 0) {
		const { destName, destPath, realSrc } = queue.shift();
		execFileSync(tool('install_name_tool'), ['-id', `@loader_path/${destName}`, destPath]);

		const deps = getMachODeps(destPath);
		for (const depRef of deps) {
			if (isMacSystemLib(depRef)) continue;
			const depBase = path.basename(depRef);
			if (depBase === destName) continue;

			const resolved = resolveMacDepPath(depRef, realSrc, searchPrefixes);
			if (!resolved) {
				throw new Error(`Could not resolve macOS dependency "${depRef}" required by ${realSrc}`);
			}

			enqueueLib(resolved, depBase);
			execFileSync(tool('install_name_tool'), ['-change', depRef, `@loader_path/${depBase}`, destPath]);
		}
	}

	// Ad-hoc sign all modified dylibs (required on Apple Silicon)
	for (const destName of copied.keys()) {
		const destPath = path.join(outDir, destName);
		execFileSync(tool('codesign'), ['--force', '--sign', '-', destPath], { stdio: 'pipe' });
	}

	log(`Bundled ${copied.size} macOS dylibs into ${outDir}`);
}

// Always the system's own: glibc, the C++ runtime, GPU drivers and what they load
const LINUX_SYSTEM_PREFIXES = [
	'ld-linux',
	'linux-vdso',
	'libc.so',
	'libm.so',
	'libdl.so',
	'librt.so',
	'libpthread.so',
	'libresolv.so',
	'libutil.so',
	'libnsl.so',
	'libcrypt.so',
	'libanl.so',
	'libmvec.so',
	'libgcc_s.so',
	'libstdc++.so',
	'libatomic.so',
	'libGL',
	'libEGL',
	'libGLES',
	'libOpenGL',
	'libgbm.so',
	'libdrm',
	'libvulkan',
	'libX11',
	'libxcb.so',
	'libdbus',
	'libsystemd',
	'libudev',
	'libselinux.so',
];

// The system's own when it has them, they fit its drivers and sound server. Not every system
// does (a plain Ubuntu desktop has no libjack, libsndio or libvdpau) and libmpv doesn't load
// without them, so a copy goes into fallback/. LibmpvResolver.ts picks the missing ones.
const LINUX_FALLBACK_PREFIXES = [
	'libgomp.so',
	'libva',
	'libvdpau',
	'libwayland',
	'libXext',
	'libXrandr',
	'libXss',
	'libXv',
	'libXinerama',
	'libXcursor',
	'libXi',
	'libXfixes',
	'libXrender',
	'libXdamage',
	'libXcomposite',
	'libXxf86vm',
	'libXau',
	'libXdmcp',
	'libxcb',
	'libxkbcommon',
	'libasound',
	'libpulse',
	'libpipewire',
	'libjack',
	'libsndio',
	'libcap.so',
	'libz.so',
	'libexpat.so',
	'libfontconfig.so',
	'libfreetype.so',
	'libharfbuzz.so',
	'libfribidi.so',
	'libglib-2.0.so',
	'libgobject-2.0.so',
	'libgio-2.0.so',
	'libgmodule-2.0.so',
	'libmount.so',
	'libblkid.so',
	'libpcre',
	'libffi.so',
	'libuuid.so',
	'libgpg-error.so',
	'libgcrypt.so',
	'liblzma.so',
	'liblz4.so',
	'libzstd.so',
	'libbz2.so',
	'libnss',
	'libssl.so',
	'libcrypto.so',
	'libgmp.so',
	'libnettle.so',
	'libhogweed.so',
	'libtasn1.so',
	'libp11-kit.so',
	'libidn2.so',
	'libunistring.so',
	'libcom_err.so',
	'libkrb5',
	'libk5crypto',
	'libgssapi_krb5',
	'libkeyutils.so',
];

const startsWithAny = (soname, prefixes) => prefixes.some((prefix) => soname.startsWith(prefix));

function findLinuxLibmpv(arch) {
	const override = libmpvOverride(['.so', '.so.2']);
	if (override) {
		return override;
	}

	const archDir = arch === 'arm64' ? 'aarch64-linux-gnu' : 'x86_64-linux-gnu';
	const candidates = [
		`/usr/lib/${archDir}/libmpv.so.2`,
		'/usr/lib64/libmpv.so.2',
		'/usr/lib/libmpv.so.2',
		'/usr/local/lib/libmpv.so.2',
	];
	for (const c of candidates) {
		if (fs.existsSync(c)) return c;
	}

	try {
		const out = execFileSync(tool('ldconfig'), ['-p'], { encoding: 'utf8' });
		for (const line of out.split('\n')) {
			if (line.includes('libmpv.so.2')) {
				const idx = line.indexOf('=>');
				if (idx !== -1) {
					const libPath = line.slice(idx + 2).trim();
					if (fs.existsSync(libPath)) return libPath;
				}
			}
		}
	} catch {
		// ignore
	}
	return null;
}

function parseLdd(filePath) {
	const out = execFileSync(tool('ldd'), [filePath], { encoding: 'utf8' });
	const deps = [];
	for (const line of out.split('\n')) {
		if (line.includes('not found')) throw new Error(`${filePath} needs a library that isn't installed: ${line.trim()}`);
		const m = line.match(/^\s*(\S+)\s*=>\s*(\S+)\s*\(0x/);
		if (m) {
			deps.push({ soname: m[1], resolvedPath: m[2] });
		}
	}
	return deps;
}

function bundleLinux(arch, force) {
	const outDir = path.join(OUTPUT_BASE, `linux-${arch}`);
	const outLib = path.join(outDir, 'libmpv.so.2');

	if (!force && fs.existsSync(outLib) && fs.statSync(outLib).size > 0) {
		log(`Linux libmpv already bundled at ${outDir} (use --force to re-bundle).`);
		return;
	}

	const sourceLib = findLinuxLibmpv(arch);
	if (!sourceLib) {
		throw new Error(
			'Could not locate libmpv.so.2 on Linux. Install libmpv2 (e.g. `sudo apt install libmpv2`) or set ELECTRON_LIBMPV_PATH.'
		);
	}

	const patchelfCheck = spawnSync(tool('patchelf'), ['--version'], { stdio: 'pipe' });
	if (patchelfCheck.error || patchelfCheck.status !== 0) {
		throw new Error('patchelf is required to bundle Linux libmpv dependencies. Install it (e.g. `sudo apt install patchelf`).');
	}

	log(`Bundling Linux libmpv (${arch}) from ${sourceLib}...`);
	cleanDir(outDir);
	ensureDir(path.join(outDir, 'fallback'));

	const copied = new Map(); // name -> where it went
	const queue = [];

	function enqueueSo(srcPath, soname) {
		if (copied.has(soname)) return;
		const realSrc = fs.realpathSync(srcPath);
		const destPath = path.join(outDir, startsWithAny(soname, LINUX_FALLBACK_PREFIXES) ? 'fallback' : '', soname);
		fs.copyFileSync(realSrc, destPath);
		// same as above, copies need to be writable
		fs.chmodSync(destPath, fs.statSync(destPath).mode | 0o200);
		copied.set(soname, destPath);
		queue.push({ realSrc });
	}

	enqueueSo(sourceLib, 'libmpv.so.2');

	while (queue.length > 0) {
		const { realSrc } = queue.shift();
		const deps = parseLdd(realSrc);
		for (const { soname, resolvedPath } of deps) {
			if (startsWithAny(soname, LINUX_SYSTEM_PREFIXES)) continue;
			if (!fs.existsSync(resolvedPath)) continue;
			enqueueSo(resolvedPath, soname);
		}
	}

	// Set RUNPATH to $ORIGIN on every bundled .so so dlopen resolves bundled deps locally
	for (const destPath of copied.values()) {
		execFileSync(tool('patchelf'), ['--set-rpath', '$ORIGIN', destPath]);
	}

	log(`Bundled ${copied.size} Linux shared libraries into ${outDir}`);
}

async function main() {
	const { platform, arch, force } = parseArgs(process.argv);
	log(`Target: ${platform}-${arch}`);

	if (platform === 'win') await bundleWindows(arch, force);
	else if (platform === 'mac') bundleMac(arch, force);
	else bundleLinux(arch, force);
}

main().catch((err) => {
	console.error(`[bundle-libmpv] ERROR: ${err.message}`);
	process.exit(1);
});
