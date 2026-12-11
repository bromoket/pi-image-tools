import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "bun:test";

const EXTENSION_ROOT = fileURLToPath(new URL("..", import.meta.url));



const { readClipboardText } = (await import("../src/clipboard.ts") as any);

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
