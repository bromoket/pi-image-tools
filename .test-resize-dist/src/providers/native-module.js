import { createRequire } from "node:module";
import { hasGraphicalSession } from "../shell-environment.js";
const require = createRequire(import.meta.url);
let cachedClipboardModule;
export function loadClipboardModule(platform = process.platform, environment = process.env) {
    if (cachedClipboardModule !== undefined) {
        return cachedClipboardModule;
    }
    if (environment.TERMUX_VERSION || !hasGraphicalSession(platform, environment)) {
        cachedClipboardModule = null;
        return cachedClipboardModule;
    }
    try {
        cachedClipboardModule = require("@mariozechner/clipboard");
    }
    catch {
        cachedClipboardModule = null;
    }
    return cachedClipboardModule;
}
export class NativeModuleProvider {
    capabilities;
    moduleLoader;
    constructor(options = {}) {
        this.capabilities = {
            id: "native-module",
            name: "@mariozechner/clipboard",
            platforms: "*",
            priority: options.priority ?? 100,
        };
        this.moduleLoader = options.moduleLoader ?? loadClipboardModule;
    }
    isAvailable(context) {
        return this.moduleLoader(context.platform, context.environment) !== null;
    }
    async read(context) {
        const clipboard = this.moduleLoader(context.platform, context.environment);
        if (!clipboard) {
            return { available: false, image: null };
        }
        if (!clipboard.hasImage()) {
            return { available: true, image: null };
        }
        const imageData = await clipboard.getImageBinary();
        if (!imageData || imageData.length === 0) {
            return { available: true, image: null };
        }
        const bytes = imageData instanceof Uint8Array ? imageData : Uint8Array.from(imageData);
        return {
            available: true,
            image: {
                bytes,
                mimeType: "image/png",
            },
        };
    }
}
