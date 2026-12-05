import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import test from "node:test";

// The widget imports the real pi-tui (node_modules/@earendil-works/pi-tui, linked to the host install).
// Compiled into the repo so Node resolves it from the repo's node_modules.
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(ROOT, ".test-draft-preview-dist");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "tsconfig.json"), JSON.stringify({
  compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", outDir: ".", rootDir: "../src", skipLibCheck: true, noCheck: true },
  files: ["../src/draft-preview.ts"],
}));
execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["--yes", "-p", "typescript@5.7.3", "tsc", "-p", join(OUT, "tsconfig.json")], { stdio: "pipe" });
const { DraftPreviewWidget, THUMB_MAX_COLUMNS, THUMB_ROWS } = await import(pathToFileURL(join(OUT, "draft-preview.js")).href);
const { DraftImages, imageMarker } = await import(pathToFileURL(join(OUT, "attachment-tokens.js")).href);
const tui = await import("@earendil-works/pi-tui");
process.on("exit", () => rmSync(OUT, { recursive: true, force: true }));

const PNG_1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
/** PNG whose header claims width × height (enough for dimension sniffing; never decoded here). */
const pngHeader = (width, height) => {
  const buffer = Buffer.from(PNG_1x1, "base64");
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer.toString("base64");
};
const plain = (line) => line.replace(/\x1b_G[^\x1b]*\x1b\\/g, "").replace(/\x1b\[[0-9;]*m/g, "");
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

function harness({ images = "kitty" } = {}) {
  tui.setCapabilities({ images, trueColor: true, hyperlinks: false });
  tui.setCellDimensions({ widthPx: 10, heightPx: 20 });
  const editor = { text: "", segment: (text) => [...text].map((segment, index) => ({ segment, index, input: text })), getText() { return this.text; } };
  const fakeTui = { renders: 0, getFocusedComponent: () => editor, requestRender() { this.renders++; } };
  const draft = new DraftImages();
  return { editor, fakeTui, draft };
}

test("empty draft renders nothing (and still installs atomic tokens on the focused editor)", () => {
  const { editor, fakeTui, draft } = harness();
  const original = editor.segment;
  assert.deepEqual(new DraftPreviewWidget(fakeTui, draft).render(120), []);
  assert.notEqual(editor.segment, original, "segment() wrapped");
});

test("a thumbnail-sized image is drawn in the same frame, without a repaint request", () => {
  const { editor, fakeTui, draft } = harness();
  const id = draft.add({ type: "image", data: PNG_1x1, mimeType: "image/png" });
  editor.text = `look ${imageMarker(id)} here`;
  const lines = new DraftPreviewWidget(fakeTui, draft).render(120);
  assert.equal(lines[0], "", "a blank row separates the strip from the status line");
  assert.ok(lines[1].includes("\x1b_G"), "Kitty sequence on the first image row");
  assert.match(plain(lines.at(-1)), /\[Image #1\]/);
  assert.equal(fakeTui.renders, 0);
});

test("a large image shows loading until its thumbnail is ready, then repaints once", async () => {
  const { editor, fakeTui, draft } = harness();
  let finish;
  const resize = async () => () => new Promise((resolve) => { finish = () => resolve({ data: PNG_1x1, mimeType: "image/png" }); });
  const id = draft.add({ type: "image", data: pngHeader(4000, 3000), mimeType: "image/png" });
  editor.text = imageMarker(id);
  const widget = new DraftPreviewWidget(fakeTui, draft, { resize });
  assert.match(plain(widget.render(120)[1]), /loading/);
  await settle();
  assert.match(plain(widget.render(120)[1]), /loading/, "still loading while the worker runs");
  finish();
  await settle();
  assert.equal(fakeTui.renders, 1);
  const lines = widget.render(120);
  assert.ok(lines[1].includes("\x1b_G"));
  assert.match(plain(lines.at(-1)), /\[Image #1\]/);
});

test("visibility follows the editor text: deleting a marker hides it, undo brings it back", async () => {
  const { editor, fakeTui, draft } = harness();
  const a = draft.add({ type: "image", data: PNG_1x1, mimeType: "image/png" });
  const b = draft.add({ type: "image", data: pngHeader(2, 2), mimeType: "image/png" });
  const widget = new DraftPreviewWidget(fakeTui, draft);
  editor.text = `${imageMarker(a)} ${imageMarker(b)}`;
  widget.render(120);
  await settle();
  assert.match(plain(widget.render(120).at(-1)), /\[Image #1\].*\[Image #2\]/);
  editor.text = `${imageMarker(b)}`;
  const after = plain(widget.render(120).at(-1));
  assert.doesNotMatch(after, /#1/);
  assert.match(after, /\[Image #2\]/);
  editor.text = "";
  assert.deepEqual(widget.render(120), []);
  editor.text = `${imageMarker(a)} ${imageMarker(b)}`;
  assert.match(plain(widget.render(120).at(-1)), /\[Image #1\].*\[Image #2\]/);
});

test("large images are downscaled once to the thumbnail box, not sent at full size", async () => {
  const { editor, fakeTui, draft } = harness();
  const calls = [];
  const resize = async () => async (_bytes, _mime, options) => {
    calls.push(options);
    return { data: PNG_1x1, mimeType: "image/png" };
  };
  const id = draft.add({ type: "image", data: pngHeader(4000, 3000), mimeType: "image/png" });
  editor.text = imageMarker(id);
  const widget = new DraftPreviewWidget(fakeTui, draft, { resize });
  widget.render(120);
  await settle();
  widget.render(120);
  widget.render(80);
  assert.equal(calls.length, 1, "one resize per draft image");
  assert.equal(calls[0].maxWidth, THUMB_MAX_COLUMNS * 10);
  assert.equal(calls[0].maxHeight, THUMB_ROWS * 20);
  assert.ok(!widget.render(120)[1].includes(pngHeader(4000, 3000)), "the original bytes never reach the terminal");
});

test("a thumbnail that cannot be prepared says so and keeps its label", async () => {
  const { editor, fakeTui, draft } = harness();
  const resize = async () => async () => null;
  const id = draft.add({ type: "image", data: pngHeader(4000, 3000), mimeType: "image/png" });
  editor.text = imageMarker(id);
  const widget = new DraftPreviewWidget(fakeTui, draft, { resize });
  widget.render(120);
  await settle();
  const lines = widget.render(120).map(plain);
  assert.match(lines[1], /no preview/);
  assert.match(lines.at(-1), /\[Image #1\]/);
});

test("terminals without Kitty graphics get one label line", () => {
  const { editor, fakeTui, draft } = harness({ images: null });
  const id = draft.add({ type: "image", data: PNG_1x1, mimeType: "image/png" });
  editor.text = imageMarker(id);
  const lines = new DraftPreviewWidget(fakeTui, draft).render(80);
  assert.equal(lines.length, 1);
  assert.match(plain(lines[0]), /\[Image #1\]/);
});

test("submitting the draft clears the strip (the queue is taken by the submit)", () => {
  const { editor, fakeTui, draft } = harness();
  const id = draft.add({ type: "image", data: PNG_1x1, mimeType: "image/png" });
  editor.text = `see ${imageMarker(id)}`;
  const widget = new DraftPreviewWidget(fakeTui, draft);
  assert.ok(widget.render(120).length > 1);
  assert.equal(draft.takeForSubmit(editor.text).images.length, 1);
  // Pi clears the editor after submit; even before it does, an emptied queue shows nothing.
  assert.deepEqual(widget.render(120), []);
});

test("a typed lookalike marker with no queued image shows nothing", () => {
  const { editor, fakeTui, draft } = harness();
  editor.text = "[Image #1] typed by hand";
  assert.deepEqual(new DraftPreviewWidget(fakeTui, draft).render(120), []);
});
