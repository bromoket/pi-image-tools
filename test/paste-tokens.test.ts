import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "bun:test";
import { Editor } from "@earendil-works/pi-tui";

const paste = (await import("../src/paste-tokens.ts")) as typeof import("../src/paste-tokens.ts");
const { TOKEN_STYLE_ON } = (await import("../src/attachment-tokens.ts")) as typeof import("../src/attachment-tokens.ts");
const { loadImageToolsConfig } = (await import("../src/config.ts")) as typeof import("../src/config.ts");

const identity = (text: string) => text;
const selectList = new Proxy({}, { get: () => identity });

/** A real pi-tui Editor laid out at `width` columns, optionally with paste tokens installed. */
/** `rule: null` installs with collapsing off (a default parameter would replace `undefined`). */
function editorAt(width: number, rule: import("../src/paste-tokens.ts").PasteCollapseRule | null = paste.DEFAULT_PASTE_COLLAPSE, install = true) {
  const tui = { terminal: { rows: 40, columns: width }, requestRender() {} };
  const editor = new Editor(tui as never, { borderColor: identity, selectList } as never);
  if (install) assert.equal(paste.installPasteTokens(editor, () => rule ?? undefined), true);
  editor.render(width);
  return editor;
}

const bracketed = (text: string) => `\x1b[200~${text}\x1b[201~`;
const lines = (n: number, tag = "line") => Array.from({ length: n }, (_, i) => `${tag} ${i}`).join("\n");

test("rule: rows at the editor width decide, a lone line collapses once it wraps", () => {
  assert.equal(paste.wrappedRows("a\n\nb", 80), 3);
  assert.equal(paste.wrappedRows("x".repeat(161), 80), 3);
  assert.equal(paste.shouldCollapsePaste(lines(3), 80), true);
  assert.equal(paste.shouldCollapsePaste(lines(2), 80), false);
  assert.equal(paste.shouldCollapsePaste("x".repeat(80), 80), false);
  assert.equal(paste.shouldCollapsePaste("x".repeat(81), 80), true);
  assert.equal(paste.shouldCollapsePaste(`${"x".repeat(81)}\nshort`, 80), true);
  assert.equal(paste.shouldCollapsePaste(`${"x".repeat(81)}\nshort`, 80, { minRows: 4, singleLineMinRows: 2 }), false);
});

test("a three-line paste becomes Pi's marker and expands back on submit", () => {
  const editor = editorAt(80);
  editor.handleInput(bracketed(lines(3)));
  assert.equal(editor.getText(), "[paste #1 +3 lines]");
  assert.equal(editor.getExpandedText(), lines(3));
});

test("a single line that wraps becomes a chars marker; one that fits stays inline", () => {
  const long = editorAt(80);
  long.handleInput(bracketed("y".repeat(120)));
  assert.equal(long.getText(), "[paste #1 120 chars]");
  assert.equal(long.getExpandedText(), "y".repeat(120));

  const short = editorAt(80);
  short.handleInput(bracketed("fits on one row"));
  assert.equal(short.getText(), "fits on one row");
});

test("two short lines stay inline", () => {
  const editor = editorAt(80);
  editor.handleInput(bracketed(lines(2)));
  assert.equal(editor.getText(), lines(2));
});

test("Pi's own large-paste marker is stored once, and numbering continues across both paths", () => {
  const editor = editorAt(80);
  editor.handleInput(bracketed(lines(40, "big")));
  editor.handleInput(bracketed(lines(3, "small")));
  assert.equal(editor.getText(), "[paste #1 +40 lines][paste #2 +3 lines]");
  assert.equal(editor.getExpandedText(), `${lines(40, "big")}${lines(3, "small")}`);
});

test("one backspace removes a collapsed paste as a unit", () => {
  const editor = editorAt(80);
  editor.handleInput("a");
  editor.handleInput(bracketed(lines(4)));
  assert.equal(editor.getText(), "a[paste #1 +4 lines]");
  editor.handleInput("\x7f");
  assert.equal(editor.getText(), "a");
});

test("live paste markers are coloured like image tokens", () => {
  const editor = editorAt(80);
  editor.handleInput(bracketed(lines(3)));
  editor.handleInput(" ");
  const rendered = editor.render(80).join("\n");
  assert.ok(rendered.includes(`${TOKEN_STYLE_ON}[paste #1 +3 lines]`), rendered);
  // A typed look-alike is not a live paste and stays plain.
  const typed = editorAt(80);
  for (const char of "[paste #7 +3 lines] ") typed.handleInput(char);
  assert.ok(!typed.render(80).join("\n").includes(TOKEN_STYLE_ON));
});

test("disabled: Pi's own threshold only, markers still coloured", () => {
  const editor = editorAt(80, null);
  editor.handleInput(bracketed(lines(3)));
  assert.equal(editor.getText(), lines(3));
  editor.handleInput(bracketed(lines(12)));
  assert.ok(editor.getText().endsWith("[paste #1 +12 lines]"));
  editor.handleInput(" ");
  assert.ok(editor.render(80).join("\n").includes(`${TOKEN_STYLE_ON}[paste #1 +12 lines]`));
});

test("an editor without the pi-tui internals is left alone", () => {
  assert.equal(paste.installPasteTokens({ handlePaste() {}, render: () => [] }, () => paste.DEFAULT_PASTE_COLLAPSE), false);
  const editor = editorAt(80);
  assert.equal(paste.installPasteTokens(editor, () => paste.DEFAULT_PASTE_COLLAPSE), false, "already installed");
});

test("config: pasteCollapse defaults on, can be tuned or turned off, and rejects bad values", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-image-tools-paste-"));
  try {
    const file = join(dir, "pi-image-tools.json");
    const load = (value: unknown) => {
      writeFileSync(file, JSON.stringify(value));
      return loadImageToolsConfig(file, { platform: "linux" }).pasteCollapse;
    };
    assert.deepEqual(load({}), { minRows: 3, singleLineMinRows: 2 });
    assert.deepEqual(load({ pasteCollapse: { minRows: 5 } }), { minRows: 5, singleLineMinRows: 2 });
    assert.equal(load({ pasteCollapse: { enabled: false } }), false);
    assert.throws(() => load({ pasteCollapse: { minRows: 1 } }), /pasteCollapse\.minRows.*at least 2/);
    assert.throws(() => load({ pasteCollapse: true }), /pasteCollapse.*expected an object/);
    assert.deepEqual(loadImageToolsConfig(join(dir, "missing.json")).pasteCollapse, { minRows: 3, singleLineMinRows: 2 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
