import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { test, afterEach } from "bun:test";

const EXTENSION_ROOT = fileURLToPath(new URL("..", import.meta.url));



const configModule = (await import("../src/config.ts") as any);
const { getConfigCandidates, getConfigPath, loadImageToolsConfig } = configModule;

const AGENT_FIXTURE = process.env.PI_IMAGE_TOOLS_TEST_AGENT_DIR || "";
const DISABLED_FIXTURE = process.env.PI_IMAGE_TOOLS_TEST_AGENT_DIR_DISABLED || "";

const realEnv = { ...process.env };
afterEach(() => {
  process.env.PI_CODING_AGENT_DIR = realEnv.PI_CODING_AGENT_DIR;
});

test("candidates prefer the agent-dir root, with the package dir as legacy fallback", () => {
  const [agentConfig, legacyConfig] = getConfigCandidates();
  assert.match(agentConfig, /[\\/]pi-image-tools\.json$/);
  assert.match(legacyConfig, /[\\/]config\.json$/);
});

test.skipIf(!process.env.PI_IMAGE_TOOLS_TEST_AGENT_DIR)("the agent-dir config is chosen when it exists and parses fully", () => {
  assert.ok(AGENT_FIXTURE, "set PI_IMAGE_TOOLS_TEST_AGENT_DIR");
  process.env.PI_CODING_AGENT_DIR = AGENT_FIXTURE;
  assert.equal(getConfigPath(), join(AGENT_FIXTURE, "pi-image-tools.json"));
  const config = loadImageToolsConfig();
  assert.equal(config.enabled, true);
  assert.equal(config.debug, false);
  assert.deepEqual(config.shortcuts.pasteImage, ["ctrl+alt+v"]);
});

test("without any file, defaults resolve to the agent-dir candidate", () => {
  delete process.env.PI_CODING_AGENT_DIR;
  const path = getConfigPath();
  assert.match(path, /[\\/]pi-image-tools\.json$/);
});

test.skipIf(!process.env.PI_IMAGE_TOOLS_TEST_AGENT_DIR_DISABLED)("the agent-dir config can disable the extension", () => {
  assert.ok(DISABLED_FIXTURE, "set PI_IMAGE_TOOLS_TEST_AGENT_DIR_DISABLED");
  process.env.PI_CODING_AGENT_DIR = DISABLED_FIXTURE;
  const config = loadImageToolsConfig();
  assert.equal(config.enabled, false);
});
