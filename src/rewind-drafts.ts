import type { ExtensionAPI, ExtensionContext, SessionEntry, SessionTreeEvent } from "@earendil-works/pi-coding-agent";
import { imageMarker, referencedIds, type DraftImage } from "./attachment-tokens.js";
import { pasteMarker, PASTE_MARKER_REGEX } from "./paste-tokens.js";

/**
 * Rewinding to a user message (`/tree`, `/fork`, double Escape) puts that message back in the composer as a
 * draft: its images re-queued behind their `[Image #N]` markers, and the text pastes it was sent with collapsed
 * into Pi's own `[paste #N …]` markers again. Pi restores only the expanded text.
 *
 * - `/tree` stays in this extension instance: `session_before_tree` reads the target, `session_tree` restores.
 * - `/fork` replaces the session and re-imports every extension (Pi loads them with `moduleCache: false`), and Pi
 *   writes the selected text into the editor only after `session_start`. The draft therefore crosses the reload
 *   on `globalThis`, its images are queued at `session_start`, and the text is finished when the editor is next
 *   drawn and holds exactly the text Pi restored. Nothing races Pi's write: the restore reacts to it.
 * - Paste boundaries are gone once Pi expands a paste on submit, so the editor records the paste contents a
 *   submitted text referenced and they are kept against the user message that carried them (this Pi process
 *   only; after a restart a rewound paste comes back expanded, as in Pi).
 */

export interface RewindDraft {
  /** The text Pi restores: the message's text parts joined with no separator. */
  text: string;
  /** What the composer should hold: the text plus a marker for every image it never referenced. */
  full: string;
  images: DraftImage[];
  /** Paste contents to collapse, in the order they appear in `full`. */
  pastes: string[];
}

interface PendingText {
  expect: string;
  full: string;
  pastes: string[];
  expires: number;
}

interface SharedState {
  submitted: Array<{ contents: string[]; at: number }>;
  pastesByText: Map<string, string[]>;
  fork?: { from: string | undefined; draft: RewindDraft; expires: number };
  pending?: PendingText;
}

const SHARED = Symbol.for("pi-image-tools.rewind-drafts");
const MAX_SUBMITTED = 20;
const MAX_REMEMBERED = 200;
const SUBMIT_TTL_MS = 60 * 60 * 1000;
const HANDOFF_TTL_MS = 60 * 1000;

function shared(): SharedState {
  const scope = globalThis as Record<symbol, SharedState | undefined>;
  return (scope[SHARED] ??= { submitted: [], pastesByText: new Map() });
}

type Content = string | ReadonlyArray<{ type: string; text?: string }>;

/** Pi's `extractUserMessageText`: text parts joined with no separator. */
export function messageText(content: Content): string {
  if (!Array.isArray(content)) return content as string;
  return content.map(part => part.type === "text" ? part.text ?? "" : "").join("");
}

/** Called by the editor wrapper just before Pi expands and submits: the paste contents the text references. */
export function recordSubmittedPastes(text: string, pastes: ReadonlyMap<number, string>): void {
  const contents: string[] = [];
  for (const match of text.matchAll(PASTE_MARKER_REGEX)) {
    const content = pastes.get(Number(match[1]));
    if (content && !contents.includes(content)) contents.push(content);
  }
  if (!contents.length) return;
  const state = shared();
  state.submitted.push({ contents, at: Date.now() });
  if (state.submitted.length > MAX_SUBMITTED) state.submitted.shift();
}

/** The stored user message: keep the pastes of the newest submission it still contains verbatim. */
function rememberMessage(text: string): void {
  const state = shared();
  const now = Date.now();
  state.submitted = state.submitted.filter(entry => now - entry.at < SUBMIT_TTL_MS);
  // Newest first: a later submission of the same paste is the one this message carried.
  let index = state.submitted.length - 1;
  while (index >= 0 && !state.submitted[index]?.contents.every(content => text.includes(content.trim()))) index--;
  if (index < 0) return;
  const [entry] = state.submitted.splice(index, 1);
  state.pastesByText.delete(text);
  state.pastesByText.set(text, entry?.contents ?? []);
  for (const oldest of state.pastesByText.keys()) {
    if (state.pastesByText.size <= MAX_REMEMBERED) break;
    state.pastesByText.delete(oldest);
  }
}

/** The draft a rewind to `entry` should restore, or undefined when Pi's own text restore is already complete. */
export function rewindDraft(entry: SessionEntry | undefined): RewindDraft | undefined {
  if (entry?.type !== "message" || entry.message.role !== "user") return undefined;
  const content: Content = entry.message.content;
  const text = messageText(content);
  const images = Array.isArray(content) ? content.filter((part): part is DraftImage => part.type === "image") : [];
  const pastes = shared().pastesByText.get(text) ?? [];
  if (!images.length && !pastes.length) return undefined;
  const referenced = referencedIds(text);
  const missing = images.flatMap((_, index) => referenced.has(index + 1) ? [] : [imageMarker(index + 1)]);
  const full = missing.length ? [text, missing.join(" ")].filter(part => part.trim()).join("\n\n") : text;
  return { text, full, images, pastes };
}

/** Replace each paste content, in order, with Pi's marker; ids are 1..k as in a fresh editor. */
export function collapsePastes(text: string, contents: readonly string[]): { text: string; pastes: Map<number, string> } {
  const pastes = new Map<number, string>();
  let out = "";
  let rest = text;
  for (const content of contents) {
    // Pi trims the submitted text, so a paste at either end may have lost its outer whitespace.
    const needle = rest.includes(content) ? content : content.trim();
    const at = needle ? rest.indexOf(needle) : -1;
    if (at < 0) continue;
    const id = pastes.size + 1;
    pastes.set(id, needle);
    out += rest.slice(0, at) + pasteMarker(id, needle);
    rest = rest.slice(at + needle.length);
  }
  return { text: out + rest, pastes };
}

/** Finish the composer when it next holds `expect` (Pi's restored text or ours), unless that never happens. */
function expectText(expect: string, draft: RewindDraft): void {
  if (draft.full === expect && !draft.pastes.length) return;
  shared().pending = { expect, full: draft.full, pastes: draft.pastes, expires: Date.now() + HANDOFF_TTL_MS };
}

export interface RestorableEditor {
  getText(): string;
  setTextInternal(text: string): void;
  normalizeText?(text: string): string;
  pastes: Map<number, string>;
  pasteCounter: number;
}

/** Decodes the focused component (pi-tui hands it over untyped) into the editor internals a restore needs. */
export function isRestorableEditor(value: unknown): value is RestorableEditor {
  const editor = value as Partial<RestorableEditor> | null;
  return typeof editor === "object" && editor !== null && typeof editor.getText === "function"
    && typeof editor.setTextInternal === "function" && editor.pastes instanceof Map && typeof editor.pasteCounter === "number";
}

/**
 * Called on every frame before the editor draws. When the editor holds exactly the restored text, replace it in
 * place with the finished draft. No undo step is added: undo returns to the composer as it was before the rewind.
 */
export function applyPendingRewind(editor: RestorableEditor | undefined): boolean {
  const state = shared();
  const pending = state.pending;
  if (!pending) return false;
  if (Date.now() > pending.expires) {
    state.pending = undefined;
    return false;
  }
  if (!editor) return false;
  const expect = editor.normalizeText ? editor.normalizeText(pending.expect) : pending.expect;
  if (editor.getText() !== expect) return false;
  state.pending = undefined;
  const full = editor.normalizeText ? editor.normalizeText(pending.full) : pending.full;
  const { text, pastes } = collapsePastes(full, pending.pastes);
  editor.pastes = pastes;
  editor.pasteCounter = pastes.size;
  editor.setTextInternal(text);
  return true;
}

/** A fork's draft, for the extension instance Pi loads into the new session. */
export function takeForkDraft(previousSessionFile: string | undefined): RewindDraft | undefined {
  const state = shared();
  const fork = state.fork;
  state.fork = undefined;
  if (!fork || fork.from !== previousSessionFile || Date.now() > fork.expires) return undefined;
  expectText(fork.draft.text, fork.draft);
  return fork.draft;
}

/** Whether `/tree` landed just before the user message prepared in `rewind` (Pi then restores its text). */
function landedOnRewind(rewind: TreeRewind, { oldLeafId, newLeafId, summaryEntry }: SessionTreeEvent): boolean {
  if (rewind.signal?.aborted || oldLeafId !== rewind.oldLeafId) return false;
  // For a user entry the after-event identifies its parent (or a new summary on that parent).
  const landingParent = summaryEntry?.id === newLeafId ? summaryEntry.parentId : newLeafId;
  return landingParent === rewind.parentId;
}

interface TreeRewind {
  oldLeafId: string | null;
  parentId: string | null;
  signal: AbortSignal;
  draft: RewindDraft;
}

export function registerRewindDrafts(
  pi: ExtensionAPI,
  restore: (ctx: ExtensionContext, text: string, images: readonly DraftImage[]) => void,
): void {
  let pending: TreeRewind | undefined;
  const clear = () => { pending = undefined; };
  pi.on("session_start", clear);
  pi.on("session_shutdown", clear);

  pi.on("message_end", ({ message }) => {
    if (message.role === "user") rememberMessage(messageText((message as { content: Content }).content));
  });

  pi.on("session_before_tree", ({ preparation, signal }, ctx) => {
    clear();
    if (!ctx.hasUI || signal?.aborted) return;
    const entry = ctx.sessionManager.getEntry(preparation.targetId);
    const draft = rewindDraft(entry);
    if (draft && entry) pending = { oldLeafId: preparation.oldLeafId, parentId: entry.parentId, signal, draft };
  });

  pi.on("session_tree", (event, ctx) => {
    const rewind = pending;
    clear();
    if (!rewind || !ctx.hasUI || !landedOnRewind(rewind, event) || ctx.ui.getEditorText().trim()) return;
    // Write the expanded draft now, so Pi leaves the non-empty composer alone; pastes collapse on the next frame.
    restore(ctx, rewind.draft.full, rewind.draft.images);
    expectText(rewind.draft.full, rewind.draft);
  });

  pi.on("session_before_fork", ({ entryId, position }, ctx) => {
    const state = shared();
    state.fork = undefined;
    if (position !== "before" || !ctx.hasUI) return;
    const draft = rewindDraft(ctx.sessionManager.getEntry(entryId));
    if (draft) state.fork = { from: ctx.sessionManager.getSessionFile(), draft, expires: Date.now() + HANDOFF_TTL_MS };
  });
}
