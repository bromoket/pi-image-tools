import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import test from "node:test";

// draft-preview-layout.ts has no host imports, so it compiles standalone.
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(ROOT, ".test-draft-layout-dist");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "tsconfig.json"), JSON.stringify({
  compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", outDir: ".", rootDir: "../src", skipLibCheck: true },
  files: ["../src/draft-preview-layout.ts"],
}));
execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["--yes", "-p", "typescript@5.7.3", "tsc", "-p", join(OUT, "tsconfig.json")], { stdio: "pipe" });
const layout = await import(pathToFileURL(join(OUT, "draft-preview-layout.js")).href);
process.on("exit", () => rmSync(OUT, { recursive: true, force: true }));

const kitty = (columns, rows, id = 7) => `\x1b_Ga=T,f=100,q=2,C=1,c=${columns},r=${rows},i=${id};AAAA\x1b\\`;
/** Visible text: drop Kitty graphics and SGR escapes. */
const plain = (line) => line.replace(/\x1b_G[^\x1b]*\x1b\\/g, "").replace(/\x1b\[[0-9;]*m/g, "");
/** Column where each Kitty sequence starts, as a terminal would place it. */
const imageColumns = (line) => {
  const columns = [];
  let rest = line;
  let column = 0;
  for (;;) {
    const at = rest.indexOf("\x1b_G");
    if (at < 0) return columns;
    column += plain(rest.slice(0, at)).length;
    columns.push(column);
    rest = rest.slice(rest.indexOf("\x1b\\", at) + 2);
  }
};

test("no slots render nothing", () => {
  assert.deepEqual(layout.layoutDraftPreview([], 120), []);
});

test("kittyCellSize reads c= and r=", () => {
  assert.deepEqual(layout.kittyCellSize(kitty(18, 5)), { columns: 18, rows: 5 });
  assert.equal(layout.kittyCellSize("plain text"), undefined);
});

test("thumbnails sit side by side with their labels underneath, aligned", () => {
  const lines = layout.layoutDraftPreview([
    { id: 1, sequence: kitty(18, 5, 1), columns: 18, rows: 5 },
    { id: 3, sequence: kitty(8, 4, 3), columns: 8, rows: 4 },
  ], 120);
  assert.equal(lines.length, 6, "tallest thumbnail (5 rows) + one label row");
  assert.deepEqual(imageColumns(lines[0]), [1, 21], "indent 1; second starts after 18 cells + gap 2");
  const labels = plain(lines[5]);
  assert.equal(labels.indexOf("[Image #1]"), 1);
  assert.equal(labels.indexOf("[Image #3]"), 21);
  for (const line of lines.slice(1, 5)) assert.equal(plain(line).trim(), "");
});

test("a narrow thumbnail still reserves its label's width", () => {
  const lines = layout.layoutDraftPreview([
    { id: 1, sequence: kitty(4, 5, 1), columns: 4, rows: 5 },
    { id: 2, sequence: kitty(4, 5, 2), columns: 4, rows: 5 },
  ], 120);
  assert.deepEqual(imageColumns(lines[0]), [1, 1 + 10 + 2]);
});

test("slots that do not fit are summarised and the strip stays within the width", () => {
  const slots = [1, 2, 3, 4, 5].map((id) => ({ id, sequence: kitty(20, 5, id), columns: 20, rows: 5 }));
  const lines = layout.layoutDraftPreview(slots, 70);
  assert.equal(imageColumns(lines[0]).length, 2);
  const labels = plain(lines.at(-1));
  assert.match(labels, /\+3 more$/);
  assert.ok(labels.length <= 70, `label row is ${labels.length} cells`);
  for (const line of lines) assert.ok(plain(line).length <= 70);
});

test("too narrow for any thumbnail falls back to one label line", () => {
  const lines = layout.layoutDraftPreview([{ id: 1, sequence: kitty(20, 5), columns: 20, rows: 5 }, { id: 2, columns: 0, rows: 1, status: "loading" }], 12);
  assert.equal(lines.length, 1);
  assert.ok(plain(lines[0]).length <= 12);
  assert.ok(plain(lines[0]).startsWith(" [Image #1"));
});

test("a pending thumbnail shows its status in the image row and keeps its label", () => {
  const lines = layout.layoutDraftPreview([
    { id: 1, sequence: kitty(18, 5, 1), columns: 18, rows: 5 },
    { id: 2, columns: 0, rows: 1, status: "loading" },
  ], 120);
  assert.equal(lines.length, 6);
  assert.equal(plain(lines[0]).indexOf("loading"), 21);
  assert.equal(plain(lines[5]).indexOf("[Image #2]"), 21);
});

test("only pending thumbnails need just two lines", () => {
  const lines = layout.layoutDraftPreview([{ id: 1, columns: 0, rows: 1, status: "loading" }], 80);
  assert.equal(lines.length, 2);
});

test("labelLine truncates within the width", () => {
  const [line] = layout.labelLine([1, 2, 3, 4], 20);
  assert.ok(plain(line).length <= 20);
  assert.ok(plain(line).endsWith("…"));
});
