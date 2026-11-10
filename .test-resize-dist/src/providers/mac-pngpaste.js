import { NamespacedCommandProvider, providerImageResult } from "./provider-helpers.js";
export class PngpasteProvider extends NamespacedCommandProvider {
    constructor(options = {}) {
        super({
            id: "mac-pngpaste",
            name: "pngpaste",
            platforms: ["darwin"],
            priority: options.priority ?? 10,
        }, "pngpaste", options);
    }
    buildArgs() {
        return ["-"];
    }
    readFromResult(result) {
        return providerImageResult(new Uint8Array(result.stdout), "image/png");
    }
}
