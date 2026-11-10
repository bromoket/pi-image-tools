import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import test from "node:test";

const EXTENSION_ROOT = fileURLToPath(new URL("..", import.meta.url));
const TEST_DIST_DIR = join(EXTENSION_ROOT, ".test-fallback-dist");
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
        include: ["../src/clipboard.ts", "../src/image-transcode.ts", "../src/shell-environment.ts", "../src/powershell.ts", "../src/powershell-*.ts"],
        exclude: ["../node_modules", "../.test-fallback-dist", "../test"],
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

const { readClipboardText } = await import(pathToFileURL(join(TEST_DIST_DIR, "src", "clipboard.js")).href);

const textReader = (value) => async () => Buffer.from(value, "utf8");
const rejectingReader = () => Promise.reject(new Error("reader unavailable"));
const noNativeText = () => ({ hasImage: () => false, getImageBinary: async () => [] });

test("native clipboard text wins when the module exposes it", async () => {
  const text = await readClipboardText({
    platform: "linux",
    environment: { WAYLAND_DISPLAY: "wayland-0" },
    nativeModuleLoader: () => ({ hasText: () => true, getText: async () => "/tmp/screenshot.png", hasImage: () => false, getImageBinary: async () => [] }),
    readWithCommand: rejectingReader,
  });
  assert.equal(text, "/tmp/screenshot.png");
});

test("Wayland probes wl-paste first, then xclip", async () => {
  const calls = [];
  let text;

  text = await readClipboardText({
    platform: "linux",
    environment: { WAYLAND_DISPLAY: "wayland-0" },
    nativeModuleLoader: noNativeText,
    readWithCommand: async (command) => { calls.push(command); return Buffer.from("first", "utf8"); },
  });
  assert.equal(text, "first");
  assert.equal(calls[0], "wl-paste");

  calls.length = 0;
  text = await readClipboardText({
    platform: "linux",
    environment: { WAYLAND_DISPLAY: "wayland-0" },
    nativeModuleLoader: noNativeText,
    readWithCommand: async (command) => {
      calls.push(command);
      if (command === "wl-paste") throw new Error("unavailable");
      return Buffer.from("xclip says hi", "utf8");
    },
  });
  assert.equal(text, "xclip says hi");
  assert.deepEqual(calls, ["wl-paste", "xclip"]);
});

test("X11 sessions probe xclip first", async () => {
  const calls = [];
  await readClipboardText({
    platform: "linux",
    environment: {},
    nativeModuleLoader: noNativeText,
    readWithCommand: async (command) => { calls.push(command); return Buffer.from("ok", "utf8"); },
  });
  assert.equal(calls[0], "xclip");
});

test("macOS uses pbpaste", async () => {
  const calls = [];
  const text = await readClipboardText({
    platform: "darwin",
    environment: {},
    nativeModuleLoader: noNativeText,
    readWithCommand: async (command) => { calls.push(command); return Buffer.from("pastefile.png", "utf8"); },
  });
  assert.equal(text, "pastefile.png");
  assert.deepEqual(calls, ["pbpaste"]);
});

test("unreadable text on every backend yields null without throwing", async () => {
  const text = await readClipboardText({
    platform: "linux",
    environment: { WAYLAND_DISPLAY: "wayland-0" },
    nativeModuleLoader: noNativeText,
    readWithCommand: rejectingReader,
  });
  assert.equal(text, null);
});

test("empty text output is reported as null so the caller keeps its warning", async () => {
  const text = await readClipboardText({
    platform: "linux",
    environment: { WAYLAND_DISPLAY: "wayland-0" },
    nativeModuleLoader: noNativeText,
    readWithCommand: textReader(""),
  });
  assert.equal(text, null);
});
