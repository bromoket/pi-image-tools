import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { loadImageToolsConfig } from "./config.js";
import { DEFAULT_PASTE_COLLAPSE, type PasteCollapseRule } from "./paste-tokens.js";
import { DebugLogger } from "./debug-logger.js";
import { getErrorMessage } from "./errors.js";
import { assertImageWithinByteLimit } from "./image-size.js";
import { readClipboardText } from "./clipboard.js";
import { registerImagePasteKeybindings } from "./keybindings.js";
import { registerViewportImages } from "./viewport-images.js";
import type { ClipboardImage, PasteContext } from "./types.js";
import { DraftImages, imageMarker } from "./attachment-tokens.js";
import { DraftPreviewWidget } from "./draft-preview.js";
import { registerRewindDrafts, takeForkDraft } from "./rewind-drafts.js";

/**
 * Above-editor widget: the draft image strip (§3). It also reaches the live editor instance through the
 * TUI to install atomic tokens (§4), so it stays registered with zero height while the draft has no images.
 */
const DRAFT_WIDGET_KEY = "pi-image-tools:draft";

type WidgetUi = Pick<PasteContext["ui"], "setWidget">;

/**
 * (Re-)register the strip. Pi draws above-editor widgets in registration order and a repeated key moves
 * to the end, so registering on every paste keeps the strip directly above the composer, below the
 * capability/status line.
 */
let pasteCollapse: PasteCollapseRule | false = { ...DEFAULT_PASTE_COLLAPSE };

function mountDraftWidget(ui: WidgetUi, draft: DraftImages, logger: DebugLogger): void {
  ui.setWidget(DRAFT_WIDGET_KEY, (tui) => new DraftPreviewWidget(tui, draft, { logger, pasteCollapse }), { placement: "aboveEditor" });
}

type ClipboardModule = typeof import("./clipboard.js");
type ImagePreviewModule = typeof import("./image-preview.js");
type InlineUserPreviewModule = typeof import("./inline-user-preview.js");

const lazyModules = new Map<string, Promise<unknown>>();
const imagePreviewDisplayRegistrations = new WeakSet<ExtensionAPI>();
const inlineUserPreviewRegistrations = new WeakSet<ExtensionAPI>();
const previewRegistrationPromises = new WeakMap<ExtensionAPI, Promise<void>>();

/**
 * Lazily import and cache a module by key. The factory uses a literal
 * `import("./path.js")` so TypeScript keeps full module-type inference; the
 * key retains a single in-flight promise per module across calls.
 */
function loadModule<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const cached = lazyModules.get(key);
  if (cached !== undefined) {
    return cached as Promise<T>;
  }

  const promise = factory();
  lazyModules.set(key, promise);
  return promise;
}

async function ensureImagePreviewDisplayRegistered(
  pi: ExtensionAPI,
  logger: DebugLogger,
): Promise<ImagePreviewModule> {
  const module = await loadModule<ImagePreviewModule>("image-preview", () => import("./image-preview.js"));
  if (!imagePreviewDisplayRegistrations.has(pi)) {
    imagePreviewDisplayRegistrations.add(pi);
    module.registerImagePreviewDisplay(pi, { logger });
  }
  return module;
}

async function ensurePreviewRegistrations(pi: ExtensionAPI, logger: DebugLogger): Promise<void> {
  let registrationPromise = previewRegistrationPromises.get(pi);
  if (registrationPromise === undefined) {
    registrationPromise = (async () => {
      await ensureImagePreviewDisplayRegistered(pi, logger);

      if (!inlineUserPreviewRegistrations.has(pi)) {
        const module = await loadModule<InlineUserPreviewModule>("inline-user-preview", () => import("./inline-user-preview.js"));
        inlineUserPreviewRegistrations.add(pi);
        module.registerInlineUserImagePreview(pi, { logger });
      }
    })();
    previewRegistrationPromises.set(pi, registrationPromise);
  }

  await registrationPromise;
}

function imageToBase64(image: ClipboardImage): string {
  assertImageWithinByteLimit(image.bytes.length, "Image attachment");
  return Buffer.from(image.bytes).toString("base64");
}

function queueImageAttachment(
  ctx: PasteContext,
  draft: DraftImages,
  image: ClipboardImage,
  logger: DebugLogger,
): void {
  if (!ctx.hasUI) {
    return;
  }
  const id = draft.add({ type: "image", data: imageToBase64(image), mimeType: image.mimeType }, ctx.ui.getEditorText());
  ctx.ui.pasteToEditor(`${imageMarker(id)} `);
  mountDraftWidget(ctx.ui, draft, logger);
  ctx.ui.notify(`${imageMarker(id)} attached. Backspace removes it as one unit; it is sent with your message.`, "info");
}

export default function imageToolsExtension(pi: ExtensionAPI): void {
  const config = loadImageToolsConfig();
  if (!config.enabled) {
    return;
  }
  pasteCollapse = config.pasteCollapse;
  const logger = DebugLogger.create(config);
  registerViewportImages(pi, logger);
  const draft = new DraftImages();
  registerRewindDrafts(pi, (ctx, text, images) => {
    draft.clear();
    for (const image of images) draft.add(image);
    ctx.ui.setEditorText(text);
    mountDraftWidget(ctx.ui, draft, logger);
  });

  logger.log("extension.initialize", {
    debug: config.debug,
    pasteImageShortcutsConfigured: config.shortcuts.pasteImage !== undefined,
  });

  pi.on("session_start", async (event, ctx) => {
    try {
      const { setActiveTerminalImageSettingsCwd } = await import("./terminal-image-width.js");
      setActiveTerminalImageSettingsCwd(ctx.cwd);
      await ensurePreviewRegistrations(pi, logger);
      draft.clear();
      // A fork's draft crosses the extension reload; Pi writes its text into the editor after this event.
      const forked = event.reason === "fork" && ctx.hasUI ? takeForkDraft(event.previousSessionFile) : undefined;
      for (const image of forked?.images ?? []) draft.add(image);
      if (ctx.hasUI) {
        mountDraftWidget(ctx.ui, draft, logger);
      }
    } catch (error) {
      logger.log("preview.lazy_registration_failed", { error: getErrorMessage(error) });
    }
  });

  const pasteImageFromClipboard = async (ctx: PasteContext): Promise<void> => {
    if (!ctx.hasUI) {
      return;
    }

    try {
      const { readClipboardImage } = await loadModule<ClipboardModule>("clipboard", () => import("./clipboard.js"));
      const image = await readClipboardImage();
      if (!image) {
        // Graceful fallback: no image means the paste key should act like ordinary paste.
        // Text (typically a file path) is inserted via the editor; Pi handles plain-text
        // pastes natively, and an empty clipboard keeps the informative warning.
        const text = await readClipboardText();
        if (text) {
          ctx.ui.pasteToEditor(text);
          return;
        }
        ctx.ui.notify("No image or text found in clipboard.", "warning");
        return;
      }

      queueImageAttachment(ctx, draft, image, logger);
    } catch (error) {
      ctx.ui.notify(`Image paste failed: ${getErrorMessage(error)}`, "warning");
    }
  };

  pi.on("input", async (event) => {
    if (event.source === "extension") {
      return { action: "continue" as const };
    }

    if (draft.size === 0) {
      return { action: "continue" as const };
    }

    const resolved = draft.takeForSubmit(event.text);
    if (!resolved) {
      return { action: "continue" as const };
    }

    return {
      action: "transform" as const,
      text: resolved.text,
      images: [...(event.images ?? []), ...resolved.images],
    };
  });

  registerImagePasteKeybindings(pi, pasteImageFromClipboard, { config, logger });
}
