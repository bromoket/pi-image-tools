import { loadImageToolsConfig } from "./config.js";
import { DebugLogger } from "./debug-logger.js";
import { getErrorMessage } from "./errors.js";
import { assertImageWithinByteLimit } from "./image-size.js";
import { readClipboardText } from "./clipboard.js";
import { registerImagePasteKeybindings } from "./keybindings.js";
const IMAGE_ATTACHMENT_INDICATOR = "[󰈟 Image Attached]";
const IMAGE_PREVIEW_CUSTOM_TYPE = "pi-image-tools-preview";
const lazyModules = new Map();
const imagePreviewDisplayRegistrations = new WeakSet();
const inlineUserPreviewRegistrations = new WeakSet();
const previewRegistrationPromises = new WeakMap();
/**
 * Lazily import and cache a module by key. The factory uses a literal
 * `import("./path.js")` so TypeScript keeps full module-type inference; the
 * key retains a single in-flight promise per module across calls.
 */
function loadModule(key, factory) {
    const cached = lazyModules.get(key);
    if (cached !== undefined) {
        return cached;
    }
    const promise = factory();
    lazyModules.set(key, promise);
    return promise;
}
async function ensureImagePreviewDisplayRegistered(pi, logger) {
    const module = await loadModule("image-preview", () => import("./image-preview.js"));
    if (!imagePreviewDisplayRegistrations.has(pi)) {
        imagePreviewDisplayRegistrations.add(pi);
        module.registerImagePreviewDisplay(pi, { logger });
    }
    return module;
}
async function ensurePreviewRegistrations(pi, logger) {
    let registrationPromise = previewRegistrationPromises.get(pi);
    if (registrationPromise === undefined) {
        registrationPromise = (async () => {
            await ensureImagePreviewDisplayRegistered(pi, logger);
            if (!inlineUserPreviewRegistrations.has(pi)) {
                const module = await loadModule("inline-user-preview", () => import("./inline-user-preview.js"));
                inlineUserPreviewRegistrations.add(pi);
                module.registerInlineUserImagePreview(pi, { logger });
            }
        })();
        previewRegistrationPromises.set(pi, registrationPromise);
    }
    await registrationPromise;
}
function imageToBase64(image) {
    assertImageWithinByteLimit(image.bytes.length, "Image attachment");
    return Buffer.from(image.bytes).toString("base64");
}
function countOccurrences(text, token) {
    if (token.length === 0) {
        return 0;
    }
    let count = 0;
    let cursor = 0;
    while (cursor < text.length) {
        const index = text.indexOf(token, cursor);
        if (index === -1) {
            break;
        }
        count += 1;
        cursor = index + token.length;
    }
    return count;
}
function removeAttachmentIndicators(text) {
    const withoutMarkers = text.split(IMAGE_ATTACHMENT_INDICATOR).join("");
    return withoutMarkers.replace(/\n{3,}/g, "\n\n").trim();
}
function queueImageAttachment(ctx, pendingImages, image, successMessage) {
    pendingImages.push({
        type: "image",
        data: imageToBase64(image),
        mimeType: image.mimeType,
    });
    if (!ctx.hasUI) {
        return;
    }
    ctx.ui.pasteToEditor(`${IMAGE_ATTACHMENT_INDICATOR} `);
    ctx.ui.notify(successMessage, "info");
}
export default function imageToolsExtension(pi) {
    const config = loadImageToolsConfig();
    if (!config.enabled) {
        return;
    }
    const logger = DebugLogger.create(config);
    const pendingImages = [];
    logger.log("extension.initialize", {
        debug: config.debug,
        pasteImageShortcutsConfigured: config.shortcuts.pasteImage !== undefined,
    });
    pi.on("session_start", async (_event, ctx) => {
        try {
            const { setActiveTerminalImageSettingsCwd } = await import("./terminal-image-width.js");
            setActiveTerminalImageSettingsCwd(ctx.cwd);
            await ensurePreviewRegistrations(pi, logger);
        }
        catch (error) {
            logger.log("preview.lazy_registration_failed", { error: getErrorMessage(error) });
        }
    });
    const pasteImageFromClipboard = async (ctx) => {
        if (!ctx.hasUI) {
            return;
        }
        try {
            const { readClipboardImage } = await loadModule("clipboard", () => import("./clipboard.js"));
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
            queueImageAttachment(ctx, pendingImages, image, "Image attached from clipboard. Add your message, then send. A terminal preview will render after submit.");
        }
        catch (error) {
            ctx.ui.notify(`Image paste failed: ${getErrorMessage(error)}`, "warning");
        }
    };
    pi.on("input", async (event) => {
        if (event.source === "extension") {
            return { action: "continue" };
        }
        if (pendingImages.length === 0) {
            return { action: "continue" };
        }
        const markerCount = countOccurrences(event.text, IMAGE_ATTACHMENT_INDICATOR);
        if (markerCount === 0) {
            pendingImages.length = 0;
            return { action: "continue" };
        }
        const imagesToAttach = pendingImages.splice(0, markerCount);
        if (imagesToAttach.length === 0) {
            return { action: "continue" };
        }
        return {
            action: "transform",
            text: removeAttachmentIndicators(event.text),
            images: [...(event.images ?? []), ...imagesToAttach],
        };
    });
    registerImagePasteKeybindings(pi, pasteImageFromClipboard, { config, logger });
}
