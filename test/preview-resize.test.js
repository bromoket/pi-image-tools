import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import test from "node:test";

const EXTENSION_ROOT = fileURLToPath(new URL("..", import.meta.url));
const TEST_DIST_DIR = join(EXTENSION_ROOT, ".test-resize-dist");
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
        include: ["../index.ts", "../src/**/*.ts", "../src/**/*.d.ts"],
        exclude: ["../node_modules", "../.test-resize-dist", "../test"],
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

const { buildPreviewItems } = await import(pathToFileURL(join(TEST_DIST_DIR, "src", "image-preview.js")).href);

/** Header-only PNG: pi-tui reads dimensions straight from bytes 16..23, so 24 bytes suffice. */
function pngHeader(width, height) {
  const header = Buffer.zeros?.(24) ?? Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write("IHDR", 12);
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return header.toString("base64");
}

const OVERSIZED = { type: "image", data: pngHeader(1200, 800), mimeType: "image/png" };
const SMALL = { type: "image", data: pngHeader(8, 8), mimeType: "image/png" };

const DISABLE_SIXEL_ENV = "PI_IMAGE_TOOLS_DISABLE_SIXEL";

function previewOptions(environment) {
  return { environment: { [DISABLE_SIXEL_ENV]: "1", ...environment }, platform: "linux" };
}

test("oversized previews are downscaled to the display width via the injected host resizer", async () => {
  const calls = [];
  const items = await buildPreviewItems([OVERSIZED], {
    ...previewOptions(),
    resize: async (bytes, mimeType, options) => {
      calls.push({ bytes: bytes.length, mimeType, maxWidth: options.maxWidth });
      return { data: "resized-data", mimeType: "image/png" };
    },
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].data, "resized-data");
  assert.equal(items[0].protocol, "native");
  // 60 default cells * 8 px per cell
  assert.deepEqual(calls.map(c => c.maxWidth), [480]);
});

test("the resizer is never loaded or invoked for previews already at display size", async () => {
  const items = await buildPreviewItems([SMALL], {
    ...previewOptions(),
    resize: async () => { throw new Error("resizer must not be called"); },
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].data, SMALL.data);
});

test("a failing host resizer keeps the original payload instead of dropping the preview", async () => {
  const items = await buildPreviewItems([OVERSIZED], {
    ...previewOptions(),
    resize: async () => null,
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].data, OVERSIZED.data);
});

test("resize failures surface through the item warning path as original data", async () => {
  const items = await buildPreviewItems([OVERSIZED], {
    ...previewOptions(),
    resize: async () => { throw new Error("worker collapsed"); },
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].data, OVERSIZED.data);
});
