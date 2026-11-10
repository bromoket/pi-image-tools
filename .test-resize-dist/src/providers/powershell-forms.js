import { runPowerShellCommand } from "../powershell.js";
import { MAX_BUFFER_BYTES, READ_TIMEOUT_MS } from "./command-runner.js";
import { mapProviderReadFallback, providerEmptyImage, providerImageResult } from "./provider-helpers.js";
const READ_IMAGE_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

if (-not [System.Windows.Forms.Clipboard]::ContainsImage()) {
  return
}

$image = [System.Windows.Forms.Clipboard]::GetImage()
if ($null -eq $image) {
  return
}

$stream = New-Object System.IO.MemoryStream
try {
  $image.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
  [System.Convert]::ToBase64String($stream.ToArray())
} finally {
  $stream.Dispose()
  $image.Dispose()
}
`;
export class PowerShellFormsProvider {
    capabilities;
    powerShellRunner;
    constructor(options = {}) {
        this.capabilities = {
            id: "powershell-forms",
            name: "Windows PowerShell Forms clipboard",
            platforms: ["win32"],
            priority: options.priority ?? 20,
        };
        this.powerShellRunner = options.powerShellRunner ?? runPowerShellCommand;
    }
    isAvailable(_context) {
        return true;
    }
    read(_context) {
        const result = this.powerShellRunner(READ_IMAGE_SCRIPT, {
            encoded: true,
            maxBuffer: MAX_BUFFER_BYTES,
            sta: true,
            timeout: READ_TIMEOUT_MS,
        });
        const fallback = mapProviderReadFallback(result, false);
        if (fallback) {
            return fallback;
        }
        const base64 = result.stdout.trim();
        if (!base64) {
            return providerEmptyImage();
        }
        try {
            const bytes = Buffer.from(base64, "base64");
            if (bytes.length === 0) {
                return providerEmptyImage();
            }
            return providerImageResult(new Uint8Array(bytes), "image/png");
        }
        catch {
            return providerEmptyImage();
        }
    }
}
