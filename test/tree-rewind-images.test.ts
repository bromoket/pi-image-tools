import { expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import imageToolsExtension from "../src/index.js";

const one = { type: "image", mimeType: "image/png", data: "b25l" } as const;
const two = { type: "image", mimeType: "image/jpeg", data: "dHdv" } as const;
const three = { type: "image", mimeType: "image/png", data: "dGhyZWU=" } as const;
const text = (value: string) => ({ type: "text" as const, text: value });

function fixture(content: readonly unknown[], role = "user", parentId: string | null = "parent") {
  const target = { type: "message", id: "target", parentId, message: { role, content } };
  const subscriptions = new Map<string, Array<(event: unknown, ctx: unknown) => unknown>>();
  const pi = {
    on(name: string, handler: (event: unknown, ctx: unknown) => unknown) {
      const handlers = subscriptions.get(name) ?? [];
      handlers.push(handler);
      subscriptions.set(name, handlers);
    },
    registerShortcut() {},
  };
  let editor = "";
  const widgets = new Set<string>();
  const ctx = {
    hasUI: true,
    ui: { getEditorText: () => editor, setEditorText: (value: string) => { editor = value; }, setWidget: (key: string) => { widgets.add(key); } },
    sessionManager: { getEntry: (id: string) => id === target.id ? target : undefined },
  };
  imageToolsExtension(pi as unknown as ExtensionAPI);
  async function emit(name: string, event: Record<string, unknown>) {
    return Promise.all((subscriptions.get(name) ?? []).map(handler => handler({ ...event, type: name }, ctx)));
  }
  return {
    ctx, widgets, target,
    get editor() { return editor; },
    set editor(value: string) { editor = value; },
    before: (signal = new AbortController().signal, targetId = "target") => emit("session_before_tree", { preparation: { targetId, oldLeafId: "later" }, signal }),
    done: (values = {}) => emit("session_tree", { newLeafId: target.parentId, oldLeafId: "later", ...values }),
    emit,
    async submit(value = editor) { return (await emit("input", { source: "interactive", text: value }))[0]; },
  };
}

test("rewind keeps existing inline tokens, appends the missing token, and resends only the kept images once", async () => {
  const original = Object.freeze([Object.freeze(text("compare [Image #1] then ")), Object.freeze(text("[Image #2] and [Image #1]")), one, two, three]);
  const f = fixture(original);
  await f.before();
  expect(f.editor).toBe("");
  await f.done();
  expect(f.editor).toBe("compare [Image #1] then [Image #2] and [Image #1]\n\n[Image #3]");
  expect(f.widgets.has("pi-image-tools:draft")).toBe(true);
  expect(f.target.message.content).toBe(original);
  expect(await f.submit("compare [Image #2] and [Image #3] twice [Image #2]")).toEqual({
    action: "transform", text: "compare [Image #1] and [Image #2] twice [Image #1]", images: [two, three],
  });
  expect(await f.submit()).toEqual({ action: "continue" });
});

test("rewind restores an image-only root and preserves attachment order", async () => {
  const f = fixture([one, two], "user", null);
  await f.before();
  await f.done();
  expect(f.editor).toBe("[Image #1] [Image #2]");
  expect(await f.submit()).toEqual({ action: "transform", text: f.editor, images: [one, two] });
});

test("rewind also restores with a branch summary at the target's parent", async () => {
  const f = fixture([text("old unnumbered image"), one]);
  await f.before();
  await f.done({ newLeafId: "summary", summaryEntry: { id: "summary", parentId: "parent" } });
  expect(f.editor).toBe("old unnumbered image\n\n[Image #1]");
  expect(await f.submit()).toEqual({ action: "transform", text: f.editor, images: [one] });
});

test("tree navigation does not touch an existing draft even if it appeared after preparation", async () => {
  const f = fixture([one]);
  await f.before();
  f.editor = "do not replace [Image #1]";
  await f.done();
  expect(f.editor).toBe("do not replace [Image #1]");
  expect(await f.submit()).toEqual({ action: "continue" });
});

test("shutdown discards a pending rewind instead of leaking its images into another session", async () => {
  const f = fixture([one]);
  await f.before();
  await f.emit("session_shutdown", { reason: "resume" });
  await f.done();
  expect(f.editor).toBe("");
  expect(await f.submit("[Image #1]")).toEqual({ action: "continue" });
});

test("aborted, superseded, headless, mismatched and text/reply navigation do not queue images", async () => {
  const f = fixture([one]);
  const abort = new AbortController();
  await f.before(abort.signal);
  abort.abort();
  await f.done();
  await f.before();
  await f.before(undefined, "another-entry");
  await f.done();
  await f.before();
  await f.done({ newLeafId: "not-the-parent" });
  await f.done(); // consumed, even when it did not match
  expect(f.editor).toBe("");
  expect(await f.submit("[Image #1]")).toEqual({ action: "continue" });
  expect(f.widgets.size).toBe(0);
  const headless = fixture([one]);
  headless.ctx.hasUI = false;
  for (const other of [fixture([one], "assistant"), fixture([text("text only")]), headless]) {
    await other.before();
    await other.done();
    expect(other.editor).toBe("");
    expect(await other.submit("[Image #1]")).toEqual({ action: "continue" });
  }
});
