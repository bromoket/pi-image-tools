/**
 * Compact pasted text like an image attachment.
 *
 * Pi collapses a paste into a `[paste #N +L lines]` / `[paste #N C chars]` marker only above 10 lines or
 * 1,000 characters. `installPasteTokens` wraps one editor instance so a smaller paste that would still take
 * several rows collapses too, and colours every live paste marker like an image token.
 *
 * The wrapper reuses Pi's own paste path: `handlePaste` cleans the text (line endings, tabs, control bytes,
 * CSI-u re-encoding) and then inserts it through `insertTextAtCursorInternal`. While a paste is in flight,
 * that insert is intercepted; a cleaned text that meets the rule goes into the editor's own paste store
 * under Pi's next id and Pi's marker is inserted instead. Submit-time expansion, undo, cursor movement and
 * one-key deletion of the marker therefore stay Pi's.
 */
import { visibleWidth } from "@earendil-works/pi-tui";
import { TOKEN_STYLE_OFF, TOKEN_STYLE_ON } from "./attachment-tokens.js";

export interface PasteCollapseRule {
  /** Collapse a paste that wraps to at least this many rows at the editor width. */
  minRows: number;
  /** Collapse a single-line paste that wraps to at least this many rows. */
  singleLineMinRows: number;
}

export const DEFAULT_PASTE_COLLAPSE: PasteCollapseRule = { minRows: 3, singleLineMinRows: 2 };

/** Rows the text takes in an editor `width` columns wide (an empty line still takes one row). */
export function wrappedRows(text: string, width: number): number {
  const columns = Math.max(1, Math.floor(width));
  return text.split("\n").reduce((rows, line) => rows + Math.max(1, Math.ceil(visibleWidth(line) / columns)), 0);
}

export function shouldCollapsePaste(text: string, width: number, rule: PasteCollapseRule = DEFAULT_PASTE_COLLAPSE): boolean {
  const rows = wrappedRows(text, width);
  if (rows >= rule.minRows) return true;
  return !text.includes("\n") && rows >= rule.singleLineMinRows;
}

/** Pi's marker for a stored paste (same shape as pi-tui's `handlePaste`). */
export function pasteMarker(id: number, text: string): string {
  const lines = text.split("\n").length;
  return lines > 1 ? `[paste #${id} +${lines} lines]` : `[paste #${id} ${text.length} chars]`;
}

export const PASTE_MARKER_REGEX = /\[paste #(\d+)(?: (?:\+\d+ lines|\d+ chars))?\]/g;
const PASTE_MARKER_ONLY = /^\[paste #\d+(?: (?:\+\d+ lines|\d+ chars))?\]$/;

/** Colour live paste markers in rendered editor lines; a marker the cursor block splits is left as is. */
export function stylePasteMarkers(lines: readonly string[], validIds: ReadonlySet<number>): string[] {
  if (validIds.size === 0) return [...lines];
  const style = (full: string, id: string) => validIds.has(Number(id)) ? `${TOKEN_STYLE_ON}${full}${TOKEN_STYLE_OFF}` : full;
  return lines.map(line => line.includes("[paste #") ? line.replace(PASTE_MARKER_REGEX, style) : line);
}

/** The pi-tui Editor internals the wrapper relies on; anything else is left alone. */
interface PasteEditor {
  handlePaste(text: string): void;
  insertTextAtCursorInternal(text: string): void;
  render(width: number): string[];
  pastes: Map<number, string>;
  pasteCounter: number;
  lastWidth: number;
  getText(): string;
  submitValue?(): void;
}

export function isPasteEditor(value: unknown): value is PasteEditor {
  const editor = value as Partial<PasteEditor> | null;
  return typeof editor === "object" && editor !== null
    && typeof editor.handlePaste === "function"
    && typeof editor.insertTextAtCursorInternal === "function"
    && typeof editor.render === "function"
    && typeof editor.getText === "function"
    && editor.pastes instanceof Map
    && typeof editor.pasteCounter === "number"
    && typeof editor.lastWidth === "number";
}

const installed = new WeakSet<object>();

/**
 * Install on one editor instance. Idempotent; returns false when the editor is already wrapped or does not
 * have the pi-tui internals (then nothing changes and Pi's own threshold applies). `beforeSubmit` sees the text
 * and paste store just before Pi expands the markers and submits (used to restore pastes on a rewind).
 */
export function installPasteTokens(
  editor: unknown,
  rule: () => PasteCollapseRule | undefined,
  beforeSubmit?: (text: string, pastes: ReadonlyMap<number, string>) => void,
): boolean {
  if (!isPasteEditor(editor) || installed.has(editor)) return false;
  const submitValue = editor.submitValue;
  if (beforeSubmit && submitValue) {
    const submit = submitValue.bind(editor);
    editor.submitValue = () => {
      beforeSubmit(editor.getText(), editor.pastes);
      submit();
    };
  }
  const handlePaste = editor.handlePaste.bind(editor);
  const insert = editor.insertTextAtCursorInternal.bind(editor);
  const render = editor.render.bind(editor);
  let pasting = false;

  editor.handlePaste = (text: string) => {
    pasting = true;
    try {
      handlePaste(text);
    } finally {
      pasting = false;
    }
  };
  editor.insertTextAtCursorInternal = (text: string) => {
    const active = pasting ? rule() : undefined;
    // Only the one insert Pi's paste path makes; Pi's own markers pass through untouched.
    pasting = false;
    if (active && text.length > 0 && !PASTE_MARKER_ONLY.test(text) && shouldCollapsePaste(text, editor.lastWidth, active)) {
      editor.pasteCounter += 1;
      const id = editor.pasteCounter;
      editor.pastes.set(id, text);
      insert(pasteMarker(id, text));
      return;
    }
    insert(text);
  };
  editor.render = (width: number) => stylePasteMarkers(render(width), new Set(editor.pastes.keys()));
  installed.add(editor);
  return true;
}
