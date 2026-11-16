import { spawn } from "node:child_process";

import { hasGraphicalSession, isWaylandSession } from "./shell-environment.js";
import { transcodeToSupportedFormat, type TranscodeOptions } from "./image-transcode.js";
import { runPowerShellCommandAsync } from "./powershell.js";
import { NativeModuleProvider, loadClipboardModule } from "./providers/native-module.js";
import { OsascriptPngfProvider } from "./providers/mac-osascript-pngf.js";
import { OsascriptPublicPngProvider } from "./providers/mac-osascript-publicpng.js";
import { PngpasteProvider } from "./providers/mac-pngpaste.js";
import { PowerShellFormsProvider } from "./providers/powershell-forms.js";
import { ClipboardProviderRegistry } from "./providers/registry.js";
import { WlPasteProvider } from "./providers/wl-paste.js";
import { XclipProvider } from "./providers/xclip.js";
import type { ClipboardImage, ClipboardModule } from "./types.js";

export { hasGraphicalSession } from "./shell-environment.js";

export function buildDefaultClipboardProviderRegistry(
  platform: NodeJS.Platform,
  environment: NodeJS.ProcessEnv,
): ClipboardProviderRegistry {
  const registry = new ClipboardProviderRegistry();

  if (platform === "win32") {
    registry
      .register(new NativeModuleProvider({ priority: 10 }))
      .register(new PowerShellFormsProvider({ priority: 20 }));
    return registry;
  }

  if (platform === "linux") {
    const waylandFirst = isWaylandSession(environment);
    registry
      .register(new WlPasteProvider({ priority: waylandFirst ? 10 : 20 }))
      .register(new XclipProvider({ priority: waylandFirst ? 20 : 10 }))
      .register(new NativeModuleProvider({ priority: 30 }));
    return registry;
  }

  if (platform === "darwin") {
    registry
      .register(new PngpasteProvider({ priority: 10 }))
      .register(new OsascriptPublicPngProvider({ priority: 20 }))
      .register(new OsascriptPngfProvider({ priority: 30 }))
      .register(new NativeModuleProvider({ priority: 40 }));
    return registry;
  }

  registry.register(new NativeModuleProvider({ priority: 100 }));
  return registry;
}

function getUnavailableReaderMessage(platform: NodeJS.Platform): string {
  switch (platform) {
    case "linux":
      return "No Linux clipboard image reader is available. Install wl-clipboard or xclip, or ensure @mariozechner/clipboard is installed.";
    case "darwin":
      return "No macOS clipboard image reader is available. Install pngpaste, ensure osascript is available, or ensure @mariozechner/clipboard is installed.";
    case "win32":
      return "No Windows clipboard image reader is available. Ensure PowerShell is available or @mariozechner/clipboard is installed.";
    default:
      return `Clipboard image paste is not supported on platform: ${platform}`;
  }
}

export async function readClipboardImage(options?: {
  environment?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  registry?: ClipboardProviderRegistry;
  /**
   * Hooks for the post-read transcoding step that normalizes images into a
   * MIME type accepted by model providers. Mainly for tests; the default
   * implementation shells out to ImageMagick only when the source format isn't
   * already supported.
   */
  transcode?: TranscodeOptions;
}): Promise<ClipboardImage | null> {
  const environment = options?.environment ?? process.env;
  const platform = options?.platform ?? process.platform;

  if (environment.TERMUX_VERSION) {
    return null;
  }

  if (!hasGraphicalSession(platform, environment)) {
    throw new Error("Clipboard image paste requires a graphical desktop session with DISPLAY or WAYLAND_DISPLAY.");
  }

  const registry = options?.registry ?? buildDefaultClipboardProviderRegistry(platform, environment);
  const result = await registry.read({ platform, environment });
  if (result.image) {
    // Providers (notably wl-paste under WSLg) may return formats like
    // image/bmp that model providers reject. Normalize to PNG when needed.
    return transcodeToSupportedFormat(result.image, { platform, ...options?.transcode });
  }

  if (result.attempts.some((attempt) => attempt.available)) {
    return null;
  }

  throw new Error(getUnavailableReaderMessage(platform));
}

export interface ReadClipboardTextOptions {
  environment?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  nativeModuleLoader?: (platform: NodeJS.Platform, environment: NodeJS.ProcessEnv) => ClipboardModule | null;
  /** Injectable bounded runner for the platform text readers; fixed args, no shell, capped length. */
  readWithCommand?: (command: string, args: readonly string[]) => Promise<Buffer>;
}

const TEXT_MAX_BUFFER = 1 << 20; // 1 MiB: pasted paths never approach this.

/** Bounded child run with fixed argv, no shell; used only for the well-known text readers. */
function runBoundedCommand(command: string, args: readonly string[], timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let bytes = 0;
    const chunks: Buffer[] = [];
    let done = false;
    const finish = (error?: Error, value?: Buffer): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      if (error) reject(error);
      else resolve(value ?? Buffer.alloc(0));
    };
    child.stdout.on("data", (chunk: Buffer) => {
      if (bytes + chunk.length > TEXT_MAX_BUFFER) { finish(new Error(`clipboard text exceeded ${TEXT_MAX_BUFFER} bytes`)); return; }
      bytes += chunk.length;
      chunks.push(chunk);
    });
    child.on("error", (error: Error) => finish(error));
    child.on("close", (code) => {
      if (code === 0) finish(undefined, Buffer.concat(chunks));
      else finish(new Error(`clipboard text reader (${command}) exited ${code}`));
    });
    const timer = setTimeout(() => finish(new Error(`clipboard text reader (${command}) timed out`)), timeoutMs);
  });
}

/**
 * Graceful paste fallback: when the clipboard holds no image, a paste shortcut should behave
 * like ordinary paste and insert the clipboard text (typically a file path). Returns null when
 * no backend can read text, letting the caller keep its "no image" warning.
 */
export async function readClipboardText(options: ReadClipboardTextOptions = {}): Promise<string | null> {
  const environment = options.environment ?? process.env;
  const platform = options.platform ?? process.platform;
  const timeoutMs = 750;
  const native = options.nativeModuleLoader ?? loadClipboardModule;

  const module_ = native(platform, environment);
  if (module_?.hasText?.() === true && typeof module_.getText === "function") {
    try {
      const text = await module_.getText();
      if (typeof text === "string" && text.length > 0) return text;
      return null;
    } catch {
      // fall through to the platform readers
    }
  }

  try {
    if (platform === "linux") {
      const waylandFirst = isWaylandSession(environment);
      const readers: Array<{ command: string; args: readonly string[] }> = waylandFirst
        ? [{ command: "wl-paste", args: ["--no-newline"] }, { command: "xclip", args: ["-selection", "clipboard", "-out"] }]
        : [{ command: "xclip", args: ["-selection", "clipboard", "-out"] }, { command: "wl-paste", args: ["--no-newline"] }];
      for (const reader of readers) {
        try {
          const stdout = (options.readWithCommand ?? runBoundedCommand)(reader.command, reader.args, timeoutMs);
          const text = (await Promise.resolve(stdout)).toString("utf8");
          if (text.length > 0) return text;
        } catch {
          // try the next reader
        }
      }
      return null;
    }
    if (platform === "darwin") {
      const stdout = (options.readWithCommand ?? runBoundedCommand)("pbpaste", [], timeoutMs);
      const text = (await Promise.resolve(stdout)).toString("utf8");
      return text.length > 0 ? text : null;
    }
    if (platform === "win32") {
      const result = await runPowerShellCommandAsync("Get-Clipboard -Raw", { maxBuffer: TEXT_MAX_BUFFER, timeout: timeoutMs });
      return result.stdout.length > 0 ? result.stdout : null;
    }
    return null;
  } catch {
    return null;
  }
}
