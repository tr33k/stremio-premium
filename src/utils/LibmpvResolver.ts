import { app } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { getLogger } from './logger';
import { systemTool } from './systemTool';

const logger = getLogger('LibmpvResolver');

function getPlatformLibName(): string {
    if (process.platform === 'win32') return 'libmpv-2.dll';
    if (process.platform === 'darwin') return 'libmpv.2.dylib';
    return 'libmpv.so.2';
}

function getPlatformSlug(): string {
    if (process.platform === 'win32') return 'win';
    if (process.platform === 'darwin') return 'mac';
    return 'linux';
}

// names of the libraries this Linux system has, for our architecture
function systemLibraries(): Set<string> {
    const arch = process.arch === 'arm64' ? 'AArch64' : 'x86-64';
    try {
        const list = execFileSync(systemTool('ldconfig'), ['-p'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
        return new Set(list.split('\n').filter(line => line.includes(arch)).map(line => line.trim().split(' ')[0]));
    } catch (err) {
        logger.warn(`Could not list the system's libraries, using our own: ${err}`);
        return new Set();
    }
}

// libmpv needs some libraries that not every Linux has. We ship those in fallback/, but the
// system's own fit its drivers better. So only when some are missing, libmpv is loaded from a
// folder of links to the bundle plus the missing ones (it looks for libraries next to itself).
function addMissingLibraries(bundleDir: string, libName: string): string {
    const bundled = join(bundleDir, libName);
    const fallbackDir = join(bundleDir, 'fallback');
    if (!existsSync(fallbackDir)) return bundled;
    try {
        const available = systemLibraries();
        const missing = readdirSync(fallbackDir).filter(name => !available.has(name));
        if (missing.length === 0) return bundled;

        // made again on every start, an AppImage has another path each time
        const linkDir = join(app.getPath('userData'), 'mpv-libs');
        rmSync(linkDir, { recursive: true, force: true });
        mkdirSync(linkDir, { recursive: true });
        for (const name of readdirSync(bundleDir)) {
            if (name !== 'fallback') symlinkSync(join(bundleDir, name), join(linkDir, name));
        }
        for (const name of missing) symlinkSync(join(fallbackDir, name), join(linkDir, name));
        logger.info(`Using our own copy of ${missing.join(', ')}`);
        return join(linkDir, libName);
    } catch (err) {
        logger.warn(`Could not add the missing libraries: ${err}`);
        return bundled;
    }
}

let resolvedPath: string | null = null;

/**
 * Resolves the bundled libmpv shared library path for packaged builds and local dev.
 * Returns an empty string if ELECTRON_LIBMPV_PATH is set (letting electron-libmpv honor it)
 * or if no bundled library exists (falling back to electron-libmpv's system search paths).
 */
export function resolveBundledLibmpvPath(): string {
    resolvedPath ??= findLibmpv();
    return resolvedPath;
}

function findLibmpv(): string {
    if (process.env.ELECTRON_LIBMPV_PATH && existsSync(process.env.ELECTRON_LIBMPV_PATH)) {
        return process.env.ELECTRON_LIBMPV_PATH;
    }

    const libName = getPlatformLibName();
    const platformArch = `${getPlatformSlug()}-${process.arch}`;
    const appPath = app.getAppPath();

    const candidates: string[] = [
        // Packaged app: extraResources -> resources/libmpv/<libName>
        join(process.resourcesPath, 'libmpv', libName),
        // Packaged Windows app: extraFiles -> <exeDir>/libmpv-2.dll
        join(dirname(process.execPath), libName),
        // Packaged app legacy/fallback resource path
        join(process.resourcesPath, libName),
        // Development mode: <repo>/resources/libmpv/<platform>-<arch>/<libName>
        join(appPath, 'resources', 'libmpv', platformArch, libName),
        // Development mode when appPath points to dist/
        join(appPath, '..', 'resources', 'libmpv', platformArch, libName),
    ];

    for (const candidate of candidates) {
        if (existsSync(candidate)) {
            return process.platform === 'linux' ? addMissingLibraries(dirname(candidate), libName) : candidate;
        }
    }

    return '';
}
