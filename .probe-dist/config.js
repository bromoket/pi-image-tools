import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const CONFIG_FILE_NAME = "config.json";
const AGENT_CONFIG_FILE_NAME = "pi-image-tools.json";
const EXTENSION_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function getExtensionRoot() {
    return EXTENSION_ROOT;
}
/** The Pi agent directory: PI_CODING_AGENT_DIR when set, else the canonical user location. */
export function getAgentDirFallback(homedirFunc = homedir) {
    return process.env.PI_CODING_AGENT_DIR || join(homedirFunc(), ".pi", "agent");
}
/**
 * Config candidates, most preferred first: the agent-directory root survives every `pi update`,
 * unlike the package directory, whose files updates replace wholesale.
 */
export function getConfigCandidates() {
    return [
        join(getAgentDirFallback(), AGENT_CONFIG_FILE_NAME),
        join(getExtensionRoot(), CONFIG_FILE_NAME),
    ];
}
export function getConfigPath() {
    for (const candidate of getConfigCandidates()) {
        if (existsSync(candidate))
            return candidate;
    }
    return getConfigCandidates()[0];
}
function formatConfigPath(path, property) {
    return `${path}${property.length > 0 ? ` property \"${property}\"` : ""}`;
}
function parseBoolean(value, property, path, defaultValue = false) {
    if (value === undefined) {
        return defaultValue;
    }
    if (typeof value !== "boolean") {
        throw new Error(`Invalid pi-image-tools config at ${formatConfigPath(path, property)}: expected a boolean.`);
    }
    return value;
}
function normalizeShortcut(value, property, path) {
    if (typeof value !== "string") {
        throw new Error(`Invalid pi-image-tools config at ${formatConfigPath(path, property)}: expected a string shortcut.`);
    }
    const shortcut = value.trim();
    if (shortcut.length === 0) {
        throw new Error(`Invalid pi-image-tools config at ${formatConfigPath(path, property)}: shortcut cannot be empty.`);
    }
    return shortcut;
}
function parseShortcutList(value, property, path) {
    if (value === undefined) {
        return undefined;
    }
    const rawShortcuts = Array.isArray(value) ? value : [value];
    const shortcuts = [];
    const seen = new Set();
    for (const [index, rawShortcut] of rawShortcuts.entries()) {
        const shortcut = normalizeShortcut(rawShortcut, `${property}[${index}]`, path);
        const normalized = shortcut.toLowerCase();
        if (seen.has(normalized)) {
            continue;
        }
        seen.add(normalized);
        shortcuts.push(shortcut);
    }
    return shortcuts;
}
function getDefaultShortcutConfig(_platform) {
    return {
        avoidBuiltinConflicts: true,
        suppressBuiltinConflictWarnings: false,
    };
}
function parseShortcutConfig(value, path, platform) {
    const defaults = getDefaultShortcutConfig(platform);
    if (value === undefined) {
        return defaults;
    }
    if (!isRecord(value)) {
        throw new Error(`Invalid pi-image-tools config at ${formatConfigPath(path, "shortcuts")}: expected an object.`);
    }
    const avoidBuiltinConflicts = parseBoolean(value.avoidBuiltinConflicts, "shortcuts.avoidBuiltinConflicts", path, defaults.avoidBuiltinConflicts);
    const suppressBuiltinConflictWarnings = parseBoolean(value.suppressBuiltinConflictWarnings, "shortcuts.suppressBuiltinConflictWarnings", path, defaults.suppressBuiltinConflictWarnings);
    const pasteImage = parseShortcutList(value.pasteImage, "shortcuts.pasteImage", path);
    return pasteImage === undefined
        ? { avoidBuiltinConflicts, suppressBuiltinConflictWarnings }
        : { avoidBuiltinConflicts, suppressBuiltinConflictWarnings, pasteImage };
}
function parseConfig(rawConfig, path, platform) {
    if (!isRecord(rawConfig)) {
        throw new Error(`Invalid pi-image-tools config at ${path}: expected a JSON object.`);
    }
    return {
        debug: parseBoolean(rawConfig.debug, "debug", path),
        enabled: parseBoolean(rawConfig.enabled, "enabled", path, true),
        shortcuts: parseShortcutConfig(rawConfig.shortcuts, path, platform),
    };
}
export function loadImageToolsConfig(path = getConfigPath(), options = {}) {
    const platform = options.platform ?? process.platform;
    if (!existsSync(path)) {
        return {
            enabled: true,
            debug: false,
            shortcuts: getDefaultShortcutConfig(platform),
        };
    }
    try {
        const rawConfig = JSON.parse(readFileSync(path, "utf-8"));
        return parseConfig(rawConfig, path, platform);
    }
    catch (error) {
        if (error instanceof SyntaxError) {
            throw new Error(`Invalid pi-image-tools config at ${path}: ${error.message}`);
        }
        throw error;
    }
}
