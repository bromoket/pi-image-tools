import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

export type PasteContext = ExtensionContext;

export interface ClipboardImage {
  bytes: Uint8Array;
  mimeType: string;
}

export interface ClipboardModule {
  hasImage: () => boolean;
  getImageBinary: () => Promise<Array<number> | Uint8Array>;
  /** Optional text surface of the native module, used by the paste fallback. */
  hasText?: () => boolean;
  getText?: () => Promise<string>;
}

export type PasteImageHandler = (ctx: PasteContext) => Promise<void>;

