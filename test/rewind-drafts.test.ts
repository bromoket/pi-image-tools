import { beforeEach, expect, test } from "bun:test";
import { Editor } from "@earendil-works/pi-tui";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import imageToolsExtension from "../src/index.js";

const one = { type: "image", mimeType: "image/png", data: "b25l" } as const;
const two = { type: "image", mimeType: "image/jpeg", data: "dHdv" } as const;
const text = (value: string) => ({ type: "text" as const, text: value });
const identity = (value: string) => value;
const selectList = new Proxy({}, { get: () => identity });
const bracketed = (value: string) => `\x1b[200~${value}\x1b[201~`;
const block = Array.from({ length: 30 }, (_, i) => `row ${i + 1} of the pasted block`).join("\n");

// Pi re-imports extensions on a fork, so the hand-off lives on globalThis; start every test without it.
beforeEach(() => { delete (globalThis as Record<symbol, unknown>)[Symbol.for("pi-image-tools.rewind-drafts")]; });

type Handler = (event: unknown, ctx: unknown) => unknown;

/** One Pi process: a real pi-tui editor and session entries shared by every extension instance it loads. */
function host(entries: Record<string, unknown> = {}, sessionFile: string | undefined = "old.jsonl") {
  const tui = { terminal: { rows: 40, columns: 80 }, requestRender() {} };
  const editor = new Editor(tui as never, { borderColor: identity, selectList } as never);
  let widget: ((tui: unknown) => { render(width: number): string[] }) | undefined;
  const ctx = {
    hasUI: true,
    ui: {
      getEditorText: () => editor.getText(),
      setEditorText: (value: string) => editor.setText(value),
      setWidget: (_key: string, factory: typeof widget) => { widget = factory; },
      notify() {},
    },
    sessionManager: { getEntry: (id: string) => entries[id], getSessionFile: () => sessionFile },
    cwd: process.cwd(),
  };
  /** Load the extension as Pi does at startup and again after a fork. */
  function load() {
    const subscriptions = new Map<string, Handler[]>();
    const api: Record<string, unknown> = {
      on(name: string, handler: Handler) { subscriptions.set(name, [...(subscriptions.get(name) ?? []), handler]); },
    };
    // Every other ExtensionAPI registration (renderers, shortcuts) is a no-op here.
    const pi = new Proxy(api, { get: (target, key: string) => target[key] ?? (() => {}) });
    imageToolsExtension(pi as unknown as ExtensionAPI);
    const emit = async (name: string, event: Record<string, unknown> = {}) => {
      const results = [];
      for (const handler of subscriptions.get(name) ?? []) results.push(await handler({ ...event, type: name }, ctx));
      return results;
    };
    return { emit, submit: async (value = editor.getText()) => (await emit("input", { source: "interactive", text: value }))[0] };
  }
  /** One TUI frame: the above-editor widget renders before the editor, as in Pi's layout. */
  function frame() {
    widget?.({ getFocusedComponent: () => editor, requestRender() {} }).render(80);
    return editor.render(80);
  }
  return { editor, entries, load, frame };
}

const user = (id: string, content: unknown, parentId: string | null = "parent") => ({ type: "message", id, parentId, message: { role: "user", content } });

test("a fork restores the selected message's images into the extension instance Pi loads for the new session", async () => {
  const h = host({ target: user("target", [text("Bravo [Image #1] then [Image #2]"), one, two]) });
  await h.load().emit("session_before_fork", { entryId: "target", position: "before" });
  const fresh = h.load();
  await fresh.emit("session_start", { reason: "fork", previousSessionFile: "old.jsonl" });
  h.editor.setText("Bravo [Image #1] then [Image #2]"); // Pi's own editor restore, after session_start
  h.frame();
  expect(h.editor.getText()).toBe("Bravo [Image #1] then [Image #2]");
  expect(await fresh.submit()).toEqual({ action: "transform", text: "Bravo [Image #1] then [Image #2]", images: [one, two] });
});

test("a fork appends markers for images the text never referenced, once Pi has restored the text", async () => {
  const h = host({ target: user("target", [text("old unnumbered image"), one]) });
  await h.load().emit("session_before_fork", { entryId: "target", position: "before" });
  const fresh = h.load();
  await fresh.emit("session_start", { reason: "fork", previousSessionFile: "old.jsonl" });
  h.frame();
  expect(h.editor.getText()).toBe(""); // nothing happens before Pi writes the text
  h.editor.setText("old unnumbered image");
  h.frame();
  expect(h.editor.getText()).toBe("old unnumbered image\n\n[Image #1]");
  expect(await fresh.submit()).toEqual({ action: "transform", text: "old unnumbered image\n\n[Image #1]", images: [one] });
});

test("a fork restores nothing from another session, for a clone, or once the editor holds other text", async () => {
  const entries = { target: user("target", [text("plain"), one]) };
  for (const [position, previous, written] of [["before", "other.jsonl", "plain"], ["at", "old.jsonl", ""], ["before", "old.jsonl", "typed instead"]]) {
    const h = host(entries);
    await h.load().emit("session_before_fork", { entryId: "target", position });
    const fresh = h.load();
    await fresh.emit("session_start", { reason: "fork", previousSessionFile: previous });
    h.editor.setText(written);
    h.frame();
    expect(h.editor.getText()).toBe(written);
    expect(await fresh.submit()).toEqual({ action: "continue" });
  }
});

/** Type, paste and send through the real editor, then report the stored user message as Pi does. */
async function sendWithPaste(h: ReturnType<typeof host>, ext: ReturnType<ReturnType<typeof host>["load"]>) {
  await ext.emit("session_start", { reason: "startup" });
  h.frame(); // installs the per-editor wrappers
  for (const char of "see: ") h.editor.handleInput(char);
  h.editor.handleInput(bracketed(block));
  for (const char of " thanks") h.editor.handleInput(char);
  expect(h.editor.getText()).toBe("see: [paste #1 +30 lines] thanks");
  let sent = "";
  h.editor.onSubmit = (value: string) => { sent = value; };
  h.editor.handleInput("\r");
  expect(sent).toBe(`see: ${block} thanks`);
  await ext.submit(sent);
  await ext.emit("message_end", { message: { role: "user", content: [text(sent)] } });
  return sent;
}

test("a paste sent with a message comes back collapsed when /tree rewinds to it, and undo stays Pi's", async () => {
  const h = host();
  const ext = h.load();
  const sent = await sendWithPaste(h, ext);
  h.entries.target = user("target", [text(sent)]);
  await ext.emit("session_before_tree", { preparation: { targetId: "target", oldLeafId: "later" }, signal: new AbortController().signal });
  await ext.emit("session_tree", { newLeafId: "parent", oldLeafId: "later" });
  h.frame();
  expect(h.editor.getText()).toBe("see: [paste #1 +30 lines] thanks");
  expect(h.editor.getExpandedText()).toBe(sent);
  h.editor.handleInput("\x1f"); // ctrl+- : undo returns to the empty composer, not to an expanded copy
  expect(h.editor.getText()).toBe("");
});

test("a fork restores both the collapsed paste and the image", async () => {
  const h = host();
  const first = h.load();
  const sent = await sendWithPaste(h, first);
  h.entries.target = user("target", [text(sent), one]);
  await first.emit("session_before_fork", { entryId: "target", position: "before" });
  const fresh = h.load();
  await fresh.emit("session_start", { reason: "fork", previousSessionFile: "old.jsonl" });
  h.editor.setText(sent);
  h.frame();
  expect(h.editor.getText()).toBe("see: [paste #1 +30 lines] thanks\n\n[Image #1]");
  expect(h.editor.getExpandedText()).toBe(`${sent}\n\n[Image #1]`);
});

test("a message whose stored text no longer contains the paste comes back as stored", async () => {
  const h = host();
  const ext = h.load();
  await sendWithPaste(h, ext);
  h.entries.target = user("target", [text("rewritten by another extension")]);
  await ext.emit("session_before_tree", { preparation: { targetId: "target", oldLeafId: "later" }, signal: new AbortController().signal });
  await ext.emit("session_tree", { newLeafId: "parent", oldLeafId: "later" });
  h.editor.setText("rewritten by another extension"); // Pi's restore of a message we hold nothing for
  h.frame();
  expect(h.editor.getText()).toBe("rewritten by another extension");
});
