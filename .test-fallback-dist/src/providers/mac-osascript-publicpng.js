import { NamespacedCommandProvider, providerImageResult } from "./provider-helpers.js";
const PUBLIC_PNG_SCRIPT = `ObjC.import('AppKit');
const pasteboard = $.NSPasteboard.generalPasteboard;
const data = pasteboard.dataForType('public.png');
if (!data) {
  $.exit(2);
}
$.NSFileHandle.fileHandleWithStandardOutput.writeData(data);`;
export class OsascriptPublicPngProvider extends NamespacedCommandProvider {
    constructor(options = {}) {
        super({
            id: "mac-osascript-public-png",
            name: "osascript public.png",
            platforms: ["darwin"],
            priority: options.priority ?? 20,
        }, "osascript", options);
    }
    buildArgs() {
        return ["-l", "JavaScript", "-e", PUBLIC_PNG_SCRIPT];
    }
    readFromResult(result) {
        return providerImageResult(new Uint8Array(result.stdout), "image/png");
    }
}
