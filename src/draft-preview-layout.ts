/**
 * Layout for the draft image strip (operator requirements 2026-11-17, §3): every image pasted into the
 * current draft, shown before sending as one row of thumbnails with its `[Image #N]` label underneath.
 *
 * Pure and host-free so it is unit-testable. The caller supplies each slot's Kitty graphics sequence
 * (drawn with `C=1`, so the cursor stays put and the spaces after it reserve the cells) or a status text
 * while the thumbnail is still being prepared.
 */

export const LABEL_STYLE_ON = "\x1b[1;38;2;94;178;255m";
export const LABEL_STYLE_OFF = "\x1b[22;39m";
const MUTED_ON = "\x1b[2m";
const MUTED_OFF = "\x1b[22m";

const INDENT = 1;
const GAP = 2;

export interface DraftPreviewSlot {
  id: number;
  /** Kitty sequence for a ready thumbnail; omitted while pending or when no preview can be drawn. */
  sequence?: string;
  /** Cells the thumbnail occupies (from the sequence's `c=` / `r=`). */
  columns: number;
  rows: number;
  /** Shown in place of the image when there is no sequence, e.g. "loading" or "no preview". */
  status?: string;
}

export const slotLabel = (id: number): string => `[Image #${id}]`;

/** Cell size encoded in a Kitty placement (`c=` columns, `r=` rows). */
export function kittyCellSize(sequence: string): { columns: number; rows: number } | undefined {
  const controls = /\x1b_G([^;]*);/.exec(sequence)?.[1];
  if (controls === undefined) return undefined;
  const columns = Number(/(?:^|,)c=(\d+)(?:,|$)/.exec(controls)?.[1]);
  const rows = Number(/(?:^|,)r=(\d+)(?:,|$)/.exec(controls)?.[1]);
  return Number.isFinite(columns) && Number.isFinite(rows) && columns > 0 && rows > 0 ? { columns, rows } : undefined;
}

const truncate = (text: string, width: number): string => (text.length <= width ? text : `${text.slice(0, Math.max(0, width - 1))}…`);

/** One line of labels only: narrow windows and terminals without inline graphics. */
export function labelLine(ids: readonly number[], width: number): string[] {
  if (ids.length === 0 || width <= INDENT) return [];
  const plain = ids.map(slotLabel).join(" ");
  const shown = truncate(plain, width - INDENT);
  return [`${" ".repeat(INDENT)}${LABEL_STYLE_ON}${shown}${LABEL_STYLE_OFF}`];
}

/**
 * Lay out the strip for `width` columns: thumbnail rows (as tall as the tallest visible thumbnail) and
 * one label row. Slots that do not fit are summarised as "+N more". Returns [] for no slots.
 */
export function layoutDraftPreview(slots: readonly DraftPreviewSlot[], width: number): string[] {
  if (slots.length === 0) return [];
  const usable = width - INDENT;
  const slotWidth = (slot: DraftPreviewSlot) => Math.max(slot.columns, slotLabel(slot.id).length, slot.status?.length ?? 0);

  const shown: DraftPreviewSlot[] = [];
  let used = 0;
  for (let index = 0; index < slots.length; index++) {
    const slot = slots[index]!;
    const needed = (shown.length ? GAP : 0) + slotWidth(slot);
    const remainingAfter = slots.length - index - 1;
    const moreWidth = remainingAfter > 0 ? GAP + `+${remainingAfter} more`.length : 0;
    if (used + needed + moreWidth > usable) break;
    shown.push(slot);
    used += needed;
  }
  if (shown.length === 0) return labelLine(slots.map(slot => slot.id), width);

  const hidden = slots.length - shown.length;
  const imageRows = Math.max(1, ...shown.map(slot => (slot.sequence ? slot.rows : 1)));
  const rows: string[] = Array.from({ length: imageRows }, () => " ".repeat(INDENT));
  let labels = " ".repeat(INDENT);
  shown.forEach((slot, index) => {
    const cells = slotWidth(slot);
    const gap = index < shown.length - 1 ? " ".repeat(GAP) : "";
    for (let row = 0; row < imageRows; row++) {
      if (row === 0 && slot.sequence) rows[row] += `${slot.sequence}${" ".repeat(cells)}${gap}`;
      else if (row === 0 && slot.status) rows[row] += `${MUTED_ON}${slot.status.padEnd(cells)}${MUTED_OFF}${gap}`;
      else rows[row] += `${" ".repeat(cells)}${gap}`;
    }
    labels += `${LABEL_STYLE_ON}${slotLabel(slot.id)}${LABEL_STYLE_OFF}${" ".repeat(cells - slotLabel(slot.id).length)}${gap}`;
  });
  if (hidden > 0) labels += `${" ".repeat(GAP)}${MUTED_ON}+${hidden} more${MUTED_OFF}`;
  // Trailing spaces carry no information and only widen the line.
  return [...rows.map(line => line.replace(/ +$/, "")), labels.replace(/ +$/, "")];
}
