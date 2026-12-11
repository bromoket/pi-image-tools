import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "bun:test";

const EXTENSION_ROOT = fileURLToPath(new URL("..", import.meta.url));



const { buildPreviewItems }: any = (await import("../src/image-preview.ts") as any);

/** Header-only PNG: pi-tui reads dimensions straight from bytes 16..23, so 24 bytes suffice. */
function pngHeader(width, height) {
  const header = Buffer.alloc(24);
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

function previewOptions(environment?: Record<string, string>) {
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
