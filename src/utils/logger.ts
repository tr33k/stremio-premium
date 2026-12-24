// Prints "LEVEL: [ Class ] message". Used by the main process and the page.
type Level = "INFO" | "WARN" | "ERROR";

// colours only in a terminal, plain text when piped (installer log)
const COLORS: Record<Level, number> = { INFO: 32, WARN: 33, ERROR: 31 };
const colored = Boolean(process.stdout?.isTTY);

function write(level: Level, message: string, className?: string): void {
    const label = colored ? `\x1b[${COLORS[level]}m${level}\x1b[39m` : level;
    console.log(`${label}: ${className ? `[ ${className} ] ` : ""}${message}`);
}

export const getLogger = (className?: string) => ({
    info: (message: string) => write("INFO", message, className),
    error: (message: string) => write("ERROR", message, className),
    warn: (message: string) => write("WARN", message, className),
});

export default getLogger();
