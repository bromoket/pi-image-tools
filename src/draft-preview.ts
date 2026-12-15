/**
 * Draft image strip (operator requirements 2026-11-17, §3).
 *
 * One above-editor widget shows every image whose `[Image #N]` marker is in the current draft, before
 * sending. It is re-registered on every paste so Pi lists it last among above-editor widgets: directly
 * below the capability/status line and directly above the composer's rule.
 *
 * Thumbnails are downscaled once per draft image in Pi's resize worker (off the TUI thread) and drawn
 * through pi-tui's `Image`, which handles PNG conversion and Kitty ids. A thumbnail being prepared
 * shows "loading"; one that cannot be prepared shows "no preview". Deleting a marker hides its image at
 * the next frame, and undo brings it back, because visibility follows the editor text, not the queue.
 */

import type { Component, TUI } from "@earendil-works/pi-tui";
import { getCapabilities, getCellDimensions, getImageDimensions, Image } from "@earendil-works/pi-tui";

import { focusedEditor, installAtomicImageTokens, referencedIds, type DraftImage, type DraftImages } from "./attachment-tokens.js";
import { installPasteTokens, type PasteCollapseRule } from "./paste-tokens.js";
import { applyPendingRewind, isRestorableEditor, recordSubmittedPastes } from "./rewind-drafts.js";
import type { DebugLogger } from "./debug-logger.js";
import { getErrorMessage } from "./errors.js";
import { kittyCellSize, labelLine, layoutDraftPreview, type DraftPreviewSlot } from "./draft-preview-layout.js";

/** Thumbnail box in cells. Five rows keeps a screenshot recognisable without pushing the chat far up. */
export const THUMB_ROWS = 5;
export const THUMB_MAX_COLUMNS = 24;
const THUMB_MAX_BYTES = 256 * 1024;

type ResizeFn = (
  bytes: Uint8Array,
  mimeType: string,
  options: { maxWidth?: number; maxHeight?: number; maxBytes?: number },
) => Promise<{ data: string; mimeType: string } | null>;

interface Thumbnail {
  state: "pending" | "ready" | "failed";
  image?: Image;
}

async function hostResize(): Promise<ResizeFn> {
  const module_ = await import("@earendil-works/pi-coding-agent");
  if (typeof module_.resizeImage !== "function") throw new Error("pi-coding-agent exports no resizeImage");
  return (bytes, mimeType, options) => module_.resizeImage(bytes, mimeType, options);
}

/** Thumbnails per draft image object: a re-pasted image is a new object and gets its own thumbnail. */
const thumbnails = new WeakMap<DraftImage, Thumbnail>();

export interface DraftPreviewOptions {
  logger?: DebugLogger;
  /** Compact smaller text pastes into markers; `false` keeps Pi's own threshold (markers are still coloured). */
  pasteCollapse?: PasteCollapseRule | false;
  resize?: () => Promise<ResizeFn>;
}

export class DraftPreviewWidget implements Component {
  constructor(
    private readonly tui: TUI,
    private readonly draft: DraftImages,
    private readonly options: DraftPreviewOptions = {},
  ) {}

  invalidate(): void {}

  render(width: number): string[] {
    const editor = focusedEditor(this.tui);
    // Every frame: whichever editor is focused now (Pi's, Atelier's, or after a swap) gets atomic tokens.
    if (installAtomicImageTokens(editor, () => this.draft.validIds())) this.options.logger?.log("tokens.installed", {});
    if (installPasteTokens(editor, () => this.options.pasteCollapse || undefined, recordSubmittedPastes)) this.options.logger?.log("paste_tokens.installed", {});
    // Before the editor draws this frame: finish a rewound draft once the editor holds the restored text.
    if (applyPendingRewind(isRestorableEditor(editor) ? editor : undefined)) this.options.logger?.log("rewind.restored", {});
    if (this.draft.size === 0) return [];

    const text = (editor as { getText?: () => string } | undefined)?.getText?.();
    // Without a focused editor (a dialog has focus) keep showing the whole draft rather than flicker.
    const present = text === undefined ? undefined : referencedIds(text);
    const visible = this.draft.entries().filter(([id]) => present === undefined || present.has(id));
    if (visible.length === 0) return [];

    if (getCapabilities().images !== "kitty") return labelLine(visible.map(([id]) => id), width);

    const slots: DraftPreviewSlot[] = visible.map(([id, image]) => this.slot(id, image));
    const strip = layoutDraftPreview(slots, width);
    // One blank row keeps the thumbnails off the status line above (a lone label line needs no gap).
    return strip.length > 1 ? ["", ...strip] : strip;
  }

  private slot(id: number, image: DraftImage): DraftPreviewSlot {
    const thumbnail = thumbnails.get(image) ?? this.prepare(image);
    if (thumbnail.state === "ready" && thumbnail.image) {
      const sequence = thumbnail.image.render(THUMB_MAX_COLUMNS + 2)[0] ?? "";
      const size = kittyCellSize(sequence);
      if (size) return { id, sequence, ...size };
    }
    return { id, columns: 0, rows: 1, status: thumbnail.state === "pending" ? "loading" : "no preview" };
  }

  private prepare(image: DraftImage): Thumbnail {
    const thumbnail: Thumbnail = { state: "pending" };
    thumbnails.set(image, thumbnail);
    // A thumbnail-sized image needs no resize and is ready within this frame; only async results repaint.
    let synchronous = true;
    void (async () => {
      try {
        const cell = getCellDimensions();
        const maxWidth = THUMB_MAX_COLUMNS * cell.widthPx;
        const maxHeight = THUMB_ROWS * cell.heightPx;
        const dimensions = getImageDimensions(image.data, image.mimeType);
        let data = image.data;
        let mimeType = image.mimeType;
        if (!dimensions || dimensions.widthPx > maxWidth || dimensions.heightPx > maxHeight) {
          const resize = await (this.options.resize ?? hostResize)();
          const result = await resize(Buffer.from(image.data, "base64"), image.mimeType, { maxWidth, maxHeight, maxBytes: THUMB_MAX_BYTES });
          if (!result?.data) throw new Error("thumbnail resize returned nothing");
          ({ data, mimeType } = result);
        }
        thumbnail.image = new Image(data, mimeType, { fallbackColor: (text: string) => text }, {
          maxWidthCells: THUMB_MAX_COLUMNS,
          maxHeightCells: THUMB_ROWS,
        });
        thumbnail.state = "ready";
        this.options.logger?.log("draft-preview.thumbnail_ready", { mimeType, bytes: data.length });
      } catch (error) {
        thumbnail.state = "failed";
        this.options.logger?.log("draft-preview.thumbnail_failed", { error: getErrorMessage(error) });
      }
      // The TUI outlives this widget instance (a paste re-registers it), so whichever instance is live repaints.
      if (!synchronous) this.tui.requestRender();
    })();
    synchronous = false;
    return thumbnail;
  }
}
