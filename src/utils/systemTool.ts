// Full paths to system tools (taskkill, pkill, open...) so nothing on PATH with the
// same name can get run instead.
import { existsSync } from "fs";
import { join } from "path";

const UNIX_DIRS = ["/usr/bin", "/bin", "/usr/sbin", "/sbin", "/usr/local/bin"];

// windows: System32\<name>.exe, mac/linux: first standard bin dir that has it
export function systemTool(name: string): string {
    if (process.platform === "win32") {
        return join(process.env.SystemRoot || "C:\\Windows", "System32", `${name}.exe`);
    }
    const found = UNIX_DIRS.map(dir => join(dir, name)).find(path => existsSync(path));
    return found ?? join("/usr/bin", name);
}
