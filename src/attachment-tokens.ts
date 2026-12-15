/**
 * Numbered, atomic image attachment tokens for the composer (operator requirements 2026-11-17, §2 + §4).
 *
 * - A paste inserts `[Image #N]`. N is stable for the draft: deleting #1 does not renumber #2, so the
 *   marker, its preview and the queued image never disagree while editing.
 * - Only markers whose N belongs to a queued image are atomic. The editor instance's own `segment()` is
 *   wrapped (no global prototype, no editor factory) so pi-tui's existing atomic-segment machinery, the
 *   same one `[paste #N]` markers use, handles cursor movement, snapping, wrapping and whole-token
 *   backspace/delete. Text that merely looks like a marker stays ordinary text.
 * - On submit, images are attached in order of first appearance and the markers in the sent text are
 *   renumbered 1..k to match the attachment order the model receives. Unreferenced images are dropped.
 */

export const IMAGE_MARKER_REGEX = /\[Image #(\d+)\]/g;

export const imageMarker = (id: number): string => `[Image #${id}]`;

export interface DraftImage {
  type: "image";
  data: string;
  mimeType: string;
}

export class DraftImages {
  private readonly images = new Map<number, DraftImage>();

  /** Ids with a queued image; the only markers the editor treats as atomic. */
  validIds(): ReadonlySet<number> {
    return new Set(this.images.keys());
  }

  get size(): number {
    return this.images.size;
  }

  get(id: number): DraftImage | undefined {
    return this.images.get(id);
  }

  /** Ids in insertion order, for previews. */
  entries(): Array<[number, DraftImage]> {
    return [...this.images.entries()].sort(([a], [b]) => a - b);
  }

  /** Forget images whose marker is no longer in the draft (deleted, or the draft was cleared). */
  prune(draftText: string): void {
    const present = referencedIds(draftText);
    for (const id of [...this.images.keys()]) if (!present.has(id)) this.images.delete(id);
  }

  /** Queue an image and return its marker number: one past the highest live id, starting at 1. */
  add(image: DraftImage, draftText?: string): number {
    if (draftText !== undefined) this.prune(draftText);
    const id = Math.max(0, ...this.images.keys()) + 1;
    this.images.set(id, image);
    return id;
  }

  clear(): void {
    this.images.clear();
  }

  /**
   * Resolve a submitted draft: the referenced images in order of first appearance, and the text with
   * their markers renumbered 1..k. Returns undefined when nothing queued is referenced. The queue is
   * cleared either way (a sent draft owns no images afterwards).
   */
  takeForSubmit(text: string): { text: string; images: DraftImage[] } | undefined {
    const order: number[] = [];
    for (const match of text.matchAll(IMAGE_MARKER_REGEX)) {
      const id = Number(match[1]);
      if (this.images.has(id) && !order.includes(id)) order.push(id);
    }
    const images = order.map(id => this.images.get(id)!);
    this.images.clear();
    if (!order.length) return undefined;
    const renumber = new Map(order.map((id, index) => [id, index + 1]));
    const rewritten = text.replace(IMAGE_MARKER_REGEX, (full, idText: string) => {
      const next = renumber.get(Number(idText));
      return next === undefined ? full : imageMarker(next);
    });
    return { text: rewritten, images };
  }
}

export function referencedIds(text: string): Set<number> {
  const ids = new Set<number>();
  for (const match of text.matchAll(IMAGE_MARKER_REGEX)) ids.add(Number(match[1]));
  return ids;
}

export interface TextSegment {
  segment: string;
  index: number;
  input: string;
}

/**
 * Merge the graphemes covered by valid image markers into one segment each, exactly like pi-tui's
 * `segmentWithMarkers` does for `[paste #N]`. Segments already merged by the host (paste markers) are
 * kept as they are; markers never overlap paste markers.
 */
export function mergeImageMarkers(base: Iterable<TextSegment>, text: string, validIds: ReadonlySet<number>): TextSegment[] | undefined {
  if (validIds.size === 0 || !text.includes("[Image #")) return undefined;
  const spans: Array<{ start: number; end: number }> = [];
  for (const match of text.matchAll(IMAGE_MARKER_REGEX)) {
    if (validIds.has(Number(match[1]))) spans.push({ start: match.index!, end: match.index! + match[0].length });
  }
  if (!spans.length) return undefined;
  const result: TextSegment[] = [];
  let spanIndex = 0;
  for (const segment of base) {
    while (spanIndex < spans.length && spans[spanIndex]!.end <= segment.index) spanIndex++;
    const span = spans[spanIndex];
    if (span && segment.index >= span.start && segment.index < span.end) {
      if (segment.index === span.start) result.push({ segment: text.slice(span.start, span.end), index: span.start, input: text });
      continue;
    }
    result.push(segment);
  }
  return result;
}

/** Accent for live tokens (truecolor sky blue, bold); ANSI is zero-width, so wrapping/cursor maths are unchanged. */
export const TOKEN_STYLE_ON = "\x1b[1;38;2;94;178;255m", TOKEN_STYLE_OFF = "\x1b[22;39m";

/**
 * Colour valid markers in rendered editor lines. A marker interrupted by other escapes (e.g. the cursor
 * block drawn inside it) is left as is for that frame rather than risk corrupting the sequence.
 */
export function styleImageMarkers(lines: readonly string[], validIds: ReadonlySet<number>): string[] {
  if (validIds.size === 0) return [...lines];
  return lines.map(line => line.includes("[Image #")
    ? line.replace(IMAGE_MARKER_REGEX, (full, id: string) => validIds.has(Number(id)) ? `${TOKEN_STYLE_ON}${full}${TOKEN_STYLE_OFF}` : full)
    : line);
}

type SegmentingEditor = { segment(text: string, mode?: string): Iterable<TextSegment>; render?(width: number): readonly string[] };
const wrapped = new WeakSet<object>();

/** Looks like a pi-tui Editor (any subclass: Pi's, Atelier's, Zentui-wrapped). */
export function isSegmentingEditor(value: unknown): value is SegmentingEditor {
  return typeof value === "object" && value !== null && typeof (value as SegmentingEditor).segment === "function"
    && typeof (value as { getText?: unknown }).getText === "function";
}

/**
 * Wrap one editor instance's `segment()` so valid image markers are atomic. Idempotent per instance.
 * The original method keeps handling everything else (graphemes, words, paste markers).
 */
export function installAtomicImageTokens(editor: unknown, validIds: () => ReadonlySet<number>): boolean {
  if (!isSegmentingEditor(editor) || wrapped.has(editor)) return false;
  const original = editor.segment.bind(editor);
  editor.segment = (text: string, mode?: string) => {
    const base = original(text, mode);
    return mergeImageMarkers(base, text, validIds()) ?? base;
  };
  if (typeof editor.render === "function") {
    const render = editor.render.bind(editor);
    editor.render = (width: number) => styleImageMarkers(render(width), validIds());
  }
  wrapped.add(editor);
  return true;
}

/**
 * The focused editor of a TUI. `getFocusedComponent()` exists on Pi's TUI implementation but not on the
 * public interface, so it is optional here; without it, a bounded walk finds a focused editor child.
 */
export function focusedEditor(tui: unknown): unknown {
  const direct = (tui as { getFocusedComponent?: () => unknown } | null)?.getFocusedComponent?.();
  if (direct !== undefined) return direct;
  const queue: unknown[] = [...((tui as { children?: unknown[] } | null)?.children ?? [])];
  for (let visited = 0; queue.length && visited < 500; visited++) {
    const node = queue.shift();
    if (isSegmentingEditor(node) && (node as { focused?: unknown }).focused === true) return node;
    const children = (node as { children?: unknown } | null)?.children;
    if (Array.isArray(children)) queue.push(...children);
  }
  return undefined;
}
