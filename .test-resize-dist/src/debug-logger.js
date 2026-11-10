import { mkdirSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { getExtensionRoot } from "./config.js";
const DEBUG_DIRECTORY_NAME = "debug";
const DEBUG_LOG_FILE_NAME = "debug.log";
const SECRET_KEYS = /api[_-]?key|authorization|token|secret|password/i;
function redactFields(value) {
    if (Array.isArray(value))
        return value.map((entry) => redactFields(entry));
    if (value && typeof value === "object") {
        const output = {};
        for (const [key, nestedValue] of Object.entries(value)) {
            output[key] = SECRET_KEYS.test(key) ? "[REDACTED]" : redactFields(nestedValue);
        }
        return output;
    }
    return value;
}
export class DebugLogger {
    enabled;
    debugDirectory;
    logPath;
    debugDirectoryReady = false;
    writeQueue = Promise.resolve();
    constructor(enabled, extensionRoot = getExtensionRoot()) {
        this.enabled = enabled;
        this.debugDirectory = enabled ? join(extensionRoot, DEBUG_DIRECTORY_NAME) : undefined;
        this.logPath = this.debugDirectory ? join(this.debugDirectory, DEBUG_LOG_FILE_NAME) : undefined;
    }
    static create(config, options = {}) {
        return new DebugLogger(config.debug, options.extensionRoot);
    }
    log(event, fields = {}) {
        if (!this.enabled || !this.logPath) {
            return;
        }
        try {
            const redactedFields = redactFields(fields);
            const line = `${JSON.stringify({ timestamp: new Date().toISOString(), event, ...redactedFields })}\n`;
            this.writeQueue = this.writeQueue.then(() => this.appendLine(line), () => this.appendLine(line));
            void this.writeQueue.catch(() => undefined);
        }
        catch (error) {
            // Debug logging must never affect extension behavior; the write queue
            // is left untouched so subsequent log calls continue to drain normally.
            void error;
        }
    }
    flush() {
        return this.writeQueue.catch(() => undefined);
    }
    async appendLine(line) {
        if (!this.logPath) {
            return;
        }
        this.ensureDebugDirectory();
        await appendFile(this.logPath, line, "utf-8");
    }
    ensureDebugDirectory() {
        if (this.debugDirectoryReady || !this.debugDirectory) {
            return;
        }
        mkdirSync(this.debugDirectory, { recursive: true });
        this.debugDirectoryReady = true;
    }
}
