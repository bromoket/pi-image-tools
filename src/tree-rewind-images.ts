import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { imageMarker, referencedIds, type DraftImage } from "./attachment-tokens.js";

interface RewindDraft {
  oldLeafId: string | null;
  parentId: string | null;
  signal: AbortSignal;
  text: string;
  images: DraftImage[];
}

/** Pi restores the selected user's text, not their images. Reuse its lifecycle and our existing draft queue. */
export function registerTreeRewindImages(
  pi: ExtensionAPI,
  restore: (ctx: ExtensionContext, text: string, images: readonly DraftImage[]) => void,
): void {
  let pending: RewindDraft | undefined;
  const clear = () => { pending = undefined; };
  pi.on("session_start", clear);
  pi.on("session_shutdown", clear);

  pi.on("session_before_tree", ({ preparation, signal }, ctx) => {
    clear();
    if (!ctx.hasUI || signal?.aborted) return;
    const entry = ctx.sessionManager.getEntry(preparation.targetId);
    if (entry?.type !== "message" || entry.message.role !== "user" || !Array.isArray(entry.message.content)) return;
    const images = entry.message.content.filter((part): part is DraftImage => part.type === "image");
    if (!images.length) return;
    // Match Pi's editorText: concatenate text blocks with no separator.
    const text = entry.message.content.map(part => part.type === "text" ? part.text : "").join("");
    pending = { oldLeafId: preparation.oldLeafId, parentId: entry.parentId, signal, text, images };
  });

  pi.on("session_tree", ({ oldLeafId, newLeafId, summaryEntry }, ctx) => {
    const draft = pending;
    clear();
    if (!draft || draft.signal?.aborted || !ctx.hasUI || oldLeafId !== draft.oldLeafId) return;
    // For a user entry the after-event identifies its parent (or a new summary on that parent).
    const landingParent = summaryEntry?.id === newLeafId ? summaryEntry.parentId : newLeafId;
    if (landingParent !== draft.parentId || ctx.ui.getEditorText().trim()) return;

    const referenced = referencedIds(draft.text);
    const missing = draft.images.flatMap((_, index) => referenced.has(index + 1) ? [] : [imageMarker(index + 1)]);
    const text = missing.length ? [draft.text, missing.join(" ")].filter(part => part.trim()).join("\n\n") : draft.text;
    restore(ctx, text, draft.images);
  });
}
