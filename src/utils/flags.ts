// boolean settings in localStorage ("true"/"false"), missing = default
export function readFlag(key: string, defaultOn: boolean): boolean {
    const value = localStorage.getItem(key);
    return defaultOn ? value !== "false" : value === "true";
}

export function writeFlag(key: string, on: boolean): void {
    localStorage.setItem(key, on ? "true" : "false");
}
