import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import test from "node:test";

const EXTENSION_ROOT = fileURLToPath(new URL("..", import.meta.url));
const TEST_DIST_DIR = join(EXTENSION_ROOT, ".test-config-dist");
const TSCONFIG_PATH = join(TEST_DIST_DIR, "tsconfig.test.json");
const NPX_COMMAND = process.platform === "win32" ? (process.env.ComSpec || "cmd.exe") : "npx";

function compileTestModules() {
  rmSync(TEST_DIST_DIR, { recursive: true, force: true });
  mkdirSync(TEST_DIST_DIR, { recursive: true });
  writeFileSync(
    TSCONFIG_PATH,
    `${JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          noEmit: false,
          noCheck: true,
          outDir: TEST_DIST_DIR,
          rootDir: EXTENSION_ROOT,
          skipLibCheck: true,
        },
        include: ["../src/config.ts"],
        exclude: ["../node_modules", "../.test-config-dist", "../test"],
      },
      null,
      2,
    )}\n`,
    "utf-8",
  );
  const commandArgs =
    process.platform === "win32"
      ? ["/d", "/s", "/c", `npx --yes -p typescript@5.7.3 tsc -p ${TSCONFIG_PATH}`]
      : ["--yes", "-p", "typescript@5.7.3", "tsc", "-p", TSCONFIG_PATH];
  execFileSync(NPX_COMMAND, commandArgs, { cwd: EXTENSION_ROOT, stdio: "pipe" });
}
compileTestModules();

const configModule = await import(pathToFileURL(join(TEST_DIST_DIR, "src", "config.js")).href);
const { getConfigCandidates, getConfigPath, loadImageToolsConfig } = configModule;

const AGENT_FIXTURE = process.env.PI_IMAGE_TOOLS_TEST_AGENT_DIR || "";
const DISABLED_FIXTURE = process.env.PI_IMAGE_TOOLS_TEST_AGENT_DIR_DISABLED || "";

const realEnv = { ...process.env };
test.afterEach(() => {
  process.env.PI_CODING_AGENT_DIR = realEnv.PI_CODING_AGENT_DIR;
});

test("candidates prefer the agent-dir root, with the package dir as legacy fallback", () => {
  const [agentConfig, legacyConfig] = getConfigCandidates();
  assert.match(agentConfig, /[\\/]pi-image-tools\.json$/);
  assert.match(legacyConfig, /[\\/]config\.json$/);
});

test("the agent-dir config is chosen when it exists and parses fully", { skip: !process.env.PI_IMAGE_TOOLS_TEST_AGENT_DIR }, () => {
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

test("the agent-dir config can disable the extension", { skip: !process.env.PI_IMAGE_TOOLS_TEST_AGENT_DIR_DISABLED }, () => {
  assert.ok(DISABLED_FIXTURE, "set PI_IMAGE_TOOLS_TEST_AGENT_DIR_DISABLED");
  process.env.PI_CODING_AGENT_DIR = DISABLED_FIXTURE;
  const config = loadImageToolsConfig();
  assert.equal(config.enabled, false);
});
