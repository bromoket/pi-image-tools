import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { KeyId } from "@earendil-works/pi-tui";
import { DEFAULT_PASTE_COLLAPSE, type PasteCollapseRule } from "./paste-tokens.js";

const CONFIG_FILE_NAME = "config.json";
const AGENT_CONFIG_FILE_NAME = "pi-image-tools.json";
const EXTENSION_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export interface ImageToolsShortcutConfig {
  avoidBuiltinConflicts: boolean;
  suppressBuiltinConflictWarnings: boolean;
  pasteImage?: KeyId[];
}

export interface ImageToolsConfig {
  enabled: boolean;
  debug: boolean;
  shortcuts: ImageToolsShortcutConfig;
  /** Compact pasted text into a marker; `false` keeps Pi's own threshold only. */
  pasteCollapse: PasteCollapseRule | false;
}

export interface LoadImageToolsConfigOptions {
  platform?: NodeJS.Platform;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getExtensionRoot(): string {
  return EXTENSION_ROOT;
}

/** The Pi agent directory: PI_CODING_AGENT_DIR when set, else the canonical user location. */
export function getAgentDirFallback(homedirFunc: () => string = homedir): string {
  return process.env.PI_CODING_AGENT_DIR || join(homedirFunc(), ".pi", "agent");
}

/**
 * Config candidates, most preferred first: the agent-directory root survives every `pi update`,
 * unlike the package directory, whose files updates replace wholesale.
 */
export function getConfigCandidates(): string[] {
  return [
    join(getAgentDirFallback(), AGENT_CONFIG_FILE_NAME),
    join(getExtensionRoot(), CONFIG_FILE_NAME),
  ];
}

export function getConfigPath(): string {
  for (const candidate of getConfigCandidates()) {
    if (existsSync(candidate)) return candidate;
  }
  return getConfigCandidates()[0];
}

function formatConfigPath(path: string, property: string): string {
  return `${path}${property.length > 0 ? ` property \"${property}\"` : ""}`;
}

function parseBoolean(value: unknown, property: string, path: string, defaultValue = false): boolean {
  if (value === undefined) {
    return defaultValue;
  }

  if (typeof value !== "boolean") {
    throw new Error(`Invalid pi-image-tools config at ${formatConfigPath(path, property)}: expected a boolean.`);
  }

  return value;
}

function parseMinRows(value: unknown, property: string, path: string, defaultValue: number): number {
  if (value === undefined) {
    return defaultValue;
  }

  if (typeof value !== "number" || !Number.isInteger(value) || value < 2) {
    throw new Error(`Invalid pi-image-tools config at ${formatConfigPath(path, property)}: expected an integer of at least 2.`);
  }

  return value;
}

function parsePasteCollapse(value: unknown, path: string): PasteCollapseRule | false {
  if (value === undefined) {
    return { ...DEFAULT_PASTE_COLLAPSE };
  }

  if (!isRecord(value)) {
    throw new Error(`Invalid pi-image-tools config at ${formatConfigPath(path, "pasteCollapse")}: expected an object.`);
  }

  if (!parseBoolean(value.enabled, "pasteCollapse.enabled", path, true)) {
    return false;
  }

  return {
    minRows: parseMinRows(value.minRows, "pasteCollapse.minRows", path, DEFAULT_PASTE_COLLAPSE.minRows),
    singleLineMinRows: parseMinRows(value.singleLineMinRows, "pasteCollapse.singleLineMinRows", path, DEFAULT_PASTE_COLLAPSE.singleLineMinRows),
  };
}

function normalizeShortcut(value: unknown, property: string, path: string): KeyId {
  if (typeof value !== "string") {
    throw new Error(`Invalid pi-image-tools config at ${formatConfigPath(path, property)}: expected a string shortcut.`);
  }

  const shortcut = value.trim();
  if (shortcut.length === 0) {
    throw new Error(`Invalid pi-image-tools config at ${formatConfigPath(path, property)}: shortcut cannot be empty.`);
  }

  return shortcut as KeyId;
}

function parseShortcutList(value: unknown, property: string, path: string): KeyId[] | undefined {
  if (value === undefined) {
    return undefined;
  }

  const rawShortcuts = Array.isArray(value) ? value : [value];
  const shortcuts: KeyId[] = [];
  const seen = new Set<string>();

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

function getDefaultShortcutConfig(_platform: NodeJS.Platform): ImageToolsShortcutConfig {
  return {
    avoidBuiltinConflicts: true,
    suppressBuiltinConflictWarnings: false,
  };
}

function parseShortcutConfig(value: unknown, path: string, platform: NodeJS.Platform): ImageToolsShortcutConfig {
  const defaults = getDefaultShortcutConfig(platform);
  if (value === undefined) {
    return defaults;
  }

  if (!isRecord(value)) {
    throw new Error(`Invalid pi-image-tools config at ${formatConfigPath(path, "shortcuts")}: expected an object.`);
  }

  const avoidBuiltinConflicts = parseBoolean(
    value.avoidBuiltinConflicts,
    "shortcuts.avoidBuiltinConflicts",
    path,
    defaults.avoidBuiltinConflicts,
  );
  const suppressBuiltinConflictWarnings = parseBoolean(
    value.suppressBuiltinConflictWarnings,
    "shortcuts.suppressBuiltinConflictWarnings",
    path,
    defaults.suppressBuiltinConflictWarnings,
  );
  const pasteImage = parseShortcutList(value.pasteImage, "shortcuts.pasteImage", path);

  return pasteImage === undefined
    ? { avoidBuiltinConflicts, suppressBuiltinConflictWarnings }
    : { avoidBuiltinConflicts, suppressBuiltinConflictWarnings, pasteImage };
}

function parseConfig(rawConfig: unknown, path: string, platform: NodeJS.Platform): ImageToolsConfig {
  if (!isRecord(rawConfig)) {
    throw new Error(`Invalid pi-image-tools config at ${path}: expected a JSON object.`);
  }

  return {
    debug: parseBoolean(rawConfig.debug, "debug", path),
    enabled: parseBoolean(rawConfig.enabled, "enabled", path, true),
    shortcuts: parseShortcutConfig(rawConfig.shortcuts, path, platform),
    pasteCollapse: parsePasteCollapse(rawConfig.pasteCollapse, path),
  };
}

export function loadImageToolsConfig(path = getConfigPath(), options: LoadImageToolsConfigOptions = {}): ImageToolsConfig {
  const platform = options.platform ?? process.platform;
  if (!existsSync(path)) {
    return {
      enabled: true,
      debug: false,
      shortcuts: getDefaultShortcutConfig(platform),
      pasteCollapse: { ...DEFAULT_PASTE_COLLAPSE },
    };
  }

  try {
    const rawConfig = JSON.parse(readFileSync(path, "utf-8")) as unknown;
    return parseConfig(rawConfig, path, platform);
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`Invalid pi-image-tools config at ${path}: ${error.message}`);
    }

    throw error;
  }
}
