import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import test from "node:test";

// attachment-tokens.ts has no host imports, so it compiles standalone.
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(ROOT, ".test-tokens-dist");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "tsconfig.json"), JSON.stringify({
  compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", outDir: ".", rootDir: "../src", skipLibCheck: true },
  files: ["../src/attachment-tokens.ts"],
}));
execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["--yes", "-p", "typescript@5.7.3", "tsc", "-p", join(OUT, "tsconfig.json")], { stdio: "pipe" });
const tokens = await import(pathToFileURL(join(OUT, "attachment-tokens.js")).href);
process.on("exit", () => rmSync(OUT, { recursive: true, force: true }));

const img = name => ({ type: "image", data: name, mimeType: "image/png" });
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

test("paste numbering: stable ids, pruned when the marker leaves the draft", () => {
  const draft = new tokens.DraftImages();
  assert.equal(draft.add(img("a"), ""), 1);
  assert.equal(draft.add(img("b"), "[Image #1] "), 2);
  // #1 deleted from the draft: next paste is #3 (#2 keeps its number, no renumbering while editing).
  assert.equal(draft.add(img("c"), "see [Image #2] "), 3);
  assert.deepEqual([...draft.validIds()].sort(), [2, 3]);
  // Draft cleared: numbering starts over.
  assert.equal(draft.add(img("d"), ""), 1);
  assert.equal(draft.size, 1);
});

test("submit: images in order of first appearance, markers renumbered 1..k, unreferenced dropped", () => {
  const draft = new tokens.DraftImages();
  draft.add(img("one"), ""); draft.add(img("two"), "[Image #1] "); draft.add(img("three"), "[Image #1] [Image #2] ");
  const sent = draft.takeForSubmit("compare [Image #3] with [Image #1], again [Image #3]; typed [Image #9]");
  assert.deepEqual(sent.images.map(image => image.data), ["three", "one"]);
  assert.equal(sent.text, "compare [Image #1] with [Image #2], again [Image #1]; typed [Image #9]");
  assert.equal(draft.size, 0);
  assert.equal(draft.takeForSubmit("[Image #1]"), undefined);       // nothing queued: plain text
});

test("segmentation: valid markers become one atomic segment; look-alikes stay ordinary text", () => {
  const text = "a[Image #1]b [Image #7] é";
  const merged = tokens.mergeImageMarkers(graphemes.segment(text), text, new Set([1]));
  const parts = merged.map(segment => segment.segment);
  assert.ok(parts.includes("[Image #1]"));
  assert.ok(!parts.includes("[Image #7]"));                         // not queued: still per-grapheme
  assert.equal(parts.join(""), text);                               // nothing lost or duplicated
  assert.deepEqual(merged.find(segment => segment.segment === "[Image #1]").index, 1);
  assert.equal(tokens.mergeImageMarkers(graphemes.segment("plain"), "plain", new Set([1])), undefined);
  assert.equal(tokens.mergeImageMarkers(graphemes.segment(text), text, new Set()), undefined);
});

test("instance wrapper: idempotent, per-instance, keeps the original segmentation otherwise", () => {
  const make = () => ({ getText: () => "", segment: text => graphemes.segment(text) });
  const editor = make(), other = make();
  let ids = new Set([2]);
  assert.equal(tokens.installAtomicImageTokens(editor, () => ids), true);
  assert.equal(tokens.installAtomicImageTokens(editor, () => ids), false);  // no double wrap
  const segs = [...editor.segment("x[Image #2]")].map(segment => segment.segment);
  assert.deepEqual(segs, ["x", "[Image #2]"]);
  ids = new Set();                                                           // image sent: marker is text again
  assert.equal([...editor.segment("[Image #2]")].length, "[Image #2]".length);
  assert.equal([...other.segment("[Image #2]")].length, "[Image #2]".length); // other instances untouched
  assert.equal(tokens.installAtomicImageTokens({ segment: () => [] }, () => ids), false); // not an editor
});

test("focusedEditor: prefers getFocusedComponent, falls back to a focused editor child", () => {
  const editor = { getText: () => "", segment: () => [], focused: true };
  assert.equal(tokens.focusedEditor({ getFocusedComponent: () => editor }), editor);
  assert.equal(tokens.focusedEditor({ children: [{ children: [{ ...editor, focused: false }, editor] }] }), editor);
  assert.equal(tokens.focusedEditor(null), undefined);
});

test("styling: only live markers are coloured, visible text and width unchanged", () => {
  const strip = line => line.replace(/\x1b\[[0-9;]*m/g, "");
  const lines = ["a [Image #1] b [Image #4]", "plain"];
  const styled = tokens.styleImageMarkers(lines, new Set([1]));
  assert.deepEqual(styled.map(strip), lines);
  assert.ok(styled[0].includes("\x1b[1;38;2;94;178;255m[Image #1]\x1b[22;39m"));
  assert.ok(!styled[0].includes("m[Image #4]"));
  assert.deepEqual(tokens.styleImageMarkers(lines, new Set()), lines);
  const editor = { getText: () => "", segment: text => graphemes.segment(text), render: () => ["x [Image #3]"] };
  tokens.installAtomicImageTokens(editor, () => new Set([3]));
  assert.ok(editor.render(80)[0].includes("\x1b[1;38;2;94;178;255m[Image #3]"));
});
