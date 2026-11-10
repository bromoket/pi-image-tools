import { SettingsManager, getAgentDir } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { isRecord } from "./config.js";
export const DEFAULT_TERMINAL_IMAGE_WIDTH_CELLS = 60;
let activeTerminalSettingsCwd = process.cwd();
function normalizeDirectoryPath(value) {
    if (typeof value !== "string") {
        return undefined;
    }
    const trimmed = value.trim();
    if (!trimmed) {
        return undefined;
    }
    return resolve(trimmed);
}
function normalizeImageWidthCells(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        return DEFAULT_TERMINAL_IMAGE_WIDTH_CELLS;
    }
    return Math.max(1, Math.floor(value));
}
function readRawImageWidthCells(settings) {
    if (!isRecord(settings)) {
        return undefined;
    }
    return settings.terminal?.imageWidthCells;
}
function resolveSettingsManagerImageWidthCells(settingsManager) {
    const settingsManagerWithOptionalWidthGetter = settingsManager;
    if (typeof settingsManagerWithOptionalWidthGetter.getImageWidthCells === "function") {
        return settingsManagerWithOptionalWidthGetter.getImageWidthCells();
    }
    const projectWidth = readRawImageWidthCells(settingsManager.getProjectSettings());
    if (projectWidth !== undefined) {
        return projectWidth;
    }
    return readRawImageWidthCells(settingsManager.getGlobalSettings());
}
export function setActiveTerminalImageSettingsCwd(cwd) {
    const normalized = normalizeDirectoryPath(cwd);
    if (normalized) {
        activeTerminalSettingsCwd = normalized;
    }
}
export function resolveTerminalImageWidthCells(options = {}) {
    const cwd = normalizeDirectoryPath(options.cwd) ?? activeTerminalSettingsCwd;
    try {
        const settingsManager = SettingsManager.create(cwd, normalizeDirectoryPath(options.agentDir) ?? getAgentDir());
        return normalizeImageWidthCells(resolveSettingsManagerImageWidthCells(settingsManager));
    }
    catch {
        return DEFAULT_TERMINAL_IMAGE_WIDTH_CELLS;
    }
}
