<div align="center">

# pi-image-tools (bromoket fork)

Private, updateable fork of [MasuRii/pi-image-tools](https://github.com/MasuRii/pi-image-tools), integrated
for the owner's Pi harness. It keeps upstream MIT attribution and adds stable/cached rendering,
display-size worker thumbnails, ordinary-text paste fallback, durable agent-root configuration and
Atelier split-pane top-crop recovery. It registers **no slash commands** and remains the single image owner.

[![npm version](https://img.shields.io/npm/v/pi-image-tools?style=for-the-badge)](https://www.npmjs.com/package/pi-image-tools)
[![License](https://img.shields.io/github/license/MasuRii/pi-image-tools?style=for-the-badge)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Linux%20%7C%20Windows-blue?style=for-the-badge)]()

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/Y8Y01PSSVR)

Image attachment and preview extension for the **Pi coding agent**.
`pi-image-tools` lets you attach clipboard images or recent screenshots to your next user message, then preview them inline in the TUI before the message is sent.
<img width="1360" height="752" alt="image" src="https://github.com/user-attachments/assets/c7b462c4-6316-495e-a3fa-5a7e22edd91f" />

</div>

## Features

- **Clipboard image attach** with configurable keyboard shortcuts (no commands)
- **Draft image strip**: every image pasted into the current draft is shown as a thumbnail with its `[Image #N]` label before sending, directly above the composer
- **Numbered atomic tokens**: `[Image #N]` is one unit in the editor (cursor, Backspace/Delete, undo), and images follow their own markers
- **Inline preview rendering** in the TUI chat after the message is sent
- **Cross-platform clipboard backends** with platform-specific fallbacks
- **Recent-cache persistence** of clipboard images (backend retained for integrations)
- **Terminal image safety** that preserves inline image protocol rows during width fitting
- **Agent-directory configuration** that survives `pi update` (package-dir legacy fallback)

## Platform support

| Platform | Clipboard paste | Recent-cache backend | Notes |
|----------|-----------------|---------------------|-------|
| Windows | Yes | Yes | Uses native clipboard module first, then PowerShell fallback |
| Linux | Yes | Yes | Requires a graphical session; uses `wl-paste` or `xclip`, then native module fallback |
| WSL2 (WSLg) | Yes | Yes | Linux providers see Windows clipboard images as `image/bmp`; install ImageMagick (`magick`/`convert`) so they can be transcoded to PNG before attaching |
| macOS | Yes | Yes | Uses `pngpaste` first, then `osascript` and native module fallbacks |
| Termux / headless Linux | No | Limited | Clipboard image paste is disabled without a graphical session |

## Installation

### Extension folder

Place this folder in one of these locations:

| Scope | Path |
|-------|------|
| Global default | `~/.pi/agent/extensions/pi-image-tools` (respects `PI_CODING_AGENT_DIR`) |
| Project | `.pi/extensions/pi-image-tools` |

Pi auto-discovers extensions in those paths.

### Via npm

```bash
pi install npm:pi-image-tools
```

Pi supplies its own TUI/coding-agent modules at runtime. This fork declares them only as `*` peers;
never install or bundle physical copies, because duplicate TUI registries make partially scrolled Kitty
images disappear. The harness installs the branch-tracking private Git source
`git:github.com/bromoket/pi-image-tools`, not the upstream npm package.

### Via Git

```bash
pi install git:github.com/bromoket/pi-image-tools
```

## Usage

1. Copy or cut an image anywhere, then press the paste shortcut below. If the clipboard holds an
   image, it attaches to your next message and a preview renders in the chat. If it holds plain
   text or a path, do nothing: Pi's native paste handles those.
2. Send the message; the attached images are delivered to the model and previewed inline.

## Configuration

### Environment variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PI_IMAGE_TOOLS_RECENT_DIRS` | Semicolon-separated directories to search for recent images | Platform defaults listed below |
| `PI_IMAGE_TOOLS_RECENT_CACHE_DIR` | Custom cache directory for clipboard-pasted images | OS temp dir + `pi-image-tools/recent-cache` |
| `PI_IMAGE_TOOLS_MAX_IMAGE_BYTES` | Maximum accepted image payload size before attachment, recent-cache writes, and preview conversion | `20971520` (20 MB) |

Example:

```powershell
$env:PI_IMAGE_TOOLS_RECENT_DIRS = "C:\Users\me\Pictures\Screenshots;D:\Shares\Screens"
```

### Runtime config

The preferred config file lives at the Pi agent-directory root and therefore survives every
`pi update`:

```text
~/.pi/agent/pi-image-tools.json
$PI_CODING_AGENT_DIR/pi-image-tools.json when PI_CODING_AGENT_DIR is set
```

A `config.json` at the extension/package root is still honoured as a legacy fallback, but that
location is wiped by package updates; use the agent-directory file instead.

Starter template:

```json
{
  "debug": false,
  "shortcuts": {
    "pasteImage": ["ctrl+alt+v"],
    "avoidBuiltinConflicts": true,
    "suppressBuiltinConflictWarnings": true
  }
}
```

See `config/config.example.json` for the same template.

#### Debug logging

Debug logging is disabled by default. Set `debug` to `true` to append debug events to `debug/debug.log` inside the extension directory:

```json
{
  "debug": true,
  "shortcuts": {
    "pasteImage": ["ctrl+alt+v"],
    "avoidBuiltinConflicts": true,
    "suppressBuiltinConflictWarnings": true
  }
}
```

When `debug` is `false` or omitted, no debug log file is opened or written.

#### Custom shortcuts

Set `shortcuts.pasteImage` to choose the exact shortcuts registered by `pi-image-tools`. The value can be a single shortcut string or an array of shortcut strings. Add multiple entries when you want several key combinations to run the same paste-image action:

```json
{
  "debug": false,
  "shortcuts": {
    "pasteImage": ["ctrl+alt+v", "alt+v", "ctrl+shift+v"],
    "avoidBuiltinConflicts": true,
    "suppressBuiltinConflictWarnings": true
  }
}
```

A single shortcut is also valid:

```json
{
  "debug": false,
  "shortcuts": {
    "pasteImage": "ctrl+alt+v",
    "avoidBuiltinConflicts": true,
    "suppressBuiltinConflictWarnings": true
  }
}
```

Config changes are applied the next time the extension loads, so restart Pi or reload extensions after editing `config.json`.

Not every terminal can transmit every key combination to Pi. Triple-modifier shortcuts such as `ctrl+shift+alt+v` may be intercepted by the OS, terminal, shell, SSH, or tmux before Pi can see them. If a configured shortcut does not work, try a simpler shortcut such as `ctrl+alt+v`, `ctrl+shift+v`, `alt+p`, `f8`, or another function key.

Keep `shortcuts.avoidBuiltinConflicts` set to `true` to skip configured paste-image shortcuts that overlap any effective Pi built-in shortcut. Keep `shortcuts.suppressBuiltinConflictWarnings` set to `true` when your goal is specifically to remove Pi's startup conflict warning noise. Both options use the same safe mechanism: `pi-image-tools` does not register the overlapping shortcut, so Pi has nothing to warn about. For example, `ctrl+p` is skipped because Pi uses it for built-in model/session actions.

If both options are `false`, Pi handles conflicts itself. Non-reserved built-in conflicts may be taken over by `pi-image-tools`, but Pi can still print a startup warning. Reserved built-in shortcuts cannot be stolen through the extension shortcut API; Pi skips those registrations before `pi-image-tools` can handle them. To use a reserved Pi shortcut, rebind or disable the relevant built-in action in `~/.pi/agent/keybindings.json`, then restart Pi or reload extensions.

Use an empty array to disable the extension's paste-image shortcuts. The extension registers no commands;
clipboard/recent-cache helpers remain internal integration surfaces:

```json
{
  "debug": false,
  "shortcuts": {
    "pasteImage": [],
    "avoidBuiltinConflicts": true,
    "suppressBuiltinConflictWarnings": true
  }
}
```

If `shortcuts.pasteImage` is omitted, `pi-image-tools` uses non-conflicting defaults and automatically restores the previous primary shortcut when Pi's built-in `app.clipboard.pasteImage` binding is disabled or rebound.

## Default recent-image search locations

### Windows

1. Cache directory for clipboard-pasted images
2. `~/Pictures/Screenshots`
3. `~/OneDrive/Pictures/Screenshots`
4. `~/Desktop` filtered to screenshot-like names

### Linux

1. Cache directory for clipboard-pasted images
2. `~/Pictures/Screenshots`
3. `~/Pictures` filtered to screenshot-like names
4. `~/Downloads` filtered to screenshot-like names
5. `~/Desktop` filtered to screenshot-like names

### macOS

1. Cache directory for clipboard-pasted images
2. `~/Desktop` filtered to screenshot-like names
3. `~/Downloads` filtered to screenshot-like names
4. `~/Pictures/Screenshots`
5. `~/Pictures` filtered to screenshot-like names

Supported image formats:
- `.png`
- `.jpg`
- `.jpeg`
- `.webp`
- `.gif`
- `.bmp`

## Rendering details

### Draft image strip

While composing, every image whose `[Image #N]` marker is in the draft is shown as a thumbnail row:

- placed directly above the composer, below other above-editor widgets such as a status line (the widget re-registers on each paste so Pi lists it last)
- thumbnails sit side by side, at most 24 × 5 cells each, with their accent-coloured `[Image #N]` label underneath; images that do not fit the width are summarised as `+N more`
- visibility follows the editor text: deleting a token hides its thumbnail on the next frame, and undo brings it back; submitting or starting a new session clears the strip
- each draft image is downscaled once in Pi's resize worker; thumbnail-sized images are drawn in the same frame, larger ones show `loading` until ready (`no preview` if preparation fails)
- side-by-side thumbnails need Kitty graphics; other terminals get one line of labels


When you queue one or more images, the extension renders an inline preview inside the user message area.

Preview behavior:
- up to **3 images** are previewed per message
- Sixel rendering is attempted on Windows when the PowerShell `Sixel` module is already installed and on Linux when `img2sixel` is available on `PATH`
- no PowerShell modules or Linux packages are installed automatically at runtime
- native TUI image rendering is used as the fallback
- native TUI rendering uses stable `Image` instances and width-keyed lines instead of retransmitting on every repaint
- previews larger than the display width are resized once through Pi's worker before terminal rendering
- narrowed fullscreen panes recover a top-clipped Kitty anchor before Atelier overlay composition; full-width native handling is left untouched
- the fullscreen "Jump to latest message" indicator stays readable and clickable: an image reaching its row is cropped to end just above it (or kept at its own column when it does not reach the label)
- the compatibility hook is instance-local, lifecycle-disposed, and obtains TUI access through an empty widget; it never replaces the editor/footer or patches terminal writes
- image payloads over `PI_IMAGE_TOOLS_MAX_IMAGE_BYTES` are rejected before attachment, recent-cache writes, or Sixel conversion
- inline width fitting now preserves Sixel, Kitty, and iTerm image protocol rows instead of truncating them like plain text

### Clipboard readers

`pi-image-tools` uses the first available clipboard backend for the current platform:

- **Windows**
  - `@mariozechner/clipboard`
  - PowerShell `System.Windows.Forms.Clipboard`
- **Linux**
  - `wl-paste` (`wl-clipboard`) in Wayland sessions
  - `xclip` in X11 sessions
  - `@mariozechner/clipboard` fallback
- **macOS**
  - `pngpaste`
  - `osascript` PNG clipboard readers
  - `@mariozechner/clipboard` fallback

If a platform-specific reader exists but no image is currently on the clipboard, the command returns a normal “No image found in clipboard” message. If no usable reader exists at all, the extension surfaces a setup-oriented error.

## Project structure

```text
pi-image-tools/
├── index.ts                    # Root entrypoint for Pi auto-discovery
├── src/
│   ├── index.ts                # Extension bootstrap and message flow
│   ├── commands.ts             # /paste-image command registration
│   ├── clipboard.ts            # Cross-platform clipboard image reading
│   ├── config.ts               # Runtime config loading and validation
│   ├── debug-logger.ts         # File-based debug logging
│   ├── errors.ts               # Shared error normalization
│   ├── image-mime.ts           # Shared image MIME and extension mapping
│   ├── image-size.ts           # Shared image byte-size limits
│   ├── recent-images.ts        # Recent image discovery and cache management
│   ├── image-preview.ts        # Preview building and Sixel/native rendering
│   ├── attachment-tokens.ts    # Numbered atomic [Image #N] tokens and draft image queue
│   ├── draft-preview.ts        # Draft image strip widget (thumbnails, async preparation)
│   ├── draft-preview-layout.ts # Pure layout of the strip (columns, labels, overflow)
│   ├── inline-user-preview.ts  # Inline preview patching for user messages
│   ├── keybindings.ts          # Keyboard shortcut registration
│   ├── powershell.ts           # Shared PowerShell command runner
│   ├── sixel-protocol.ts       # Sixel protocol normalization and render lines
│   ├── terminal-image-width.ts # Terminal image width settings resolution
│   └── types.ts                # Shared TypeScript types
└── config/
    └── config.example.json     # Starter runtime config
```

## Troubleshooting

| Issue | Solution |
|-------|----------|
| `No image found in clipboard` | Confirm you copied an actual image, not text or a file path |
| Linux clipboard paste fails | Make sure you are in a graphical session and install `wl-clipboard` or `xclip` |
| Recent picker is empty | Add directories via `PI_IMAGE_TOOLS_RECENT_DIRS` or paste images from clipboard first so they enter the recent cache |
| `/paste-image recent` says it requires interactive mode | Run Pi in interactive TUI mode |
| Sixel preview warning appears | On Linux, install `img2sixel` (for example from `libsixel-bin`); on Windows, install the PowerShell `Sixel` module and restart Pi |

Manual Sixel installation examples:

```bash
# Debian/Ubuntu
sudo apt install libsixel-bin
```

```powershell
Install-Module -Name Sixel -Scope CurrentUser -Force -AllowClobber
```

## Development

```bash
# Type-check
npm run build

# Run tests
npm run test

# Full verification
npm run check
```

## Related Pi Extensions

- [pi-tool-display](https://github.com/MasuRii/pi-tool-display) — Compact tool rendering and diff visualization
- [pi-hide-messages](https://github.com/MasuRii/pi-hide-messages) — Hide older chat messages without losing context
- [pi-startup-redraw-fix](https://github.com/MasuRii/pi-startup-redraw-fix) — Fix terminal redraw glitches on startup
- [pi-smart-voice-notify](https://github.com/MasuRii/pi-smart-voice-notify) — Multi-channel TTS and sound notifications

## License

[MIT](LICENSE)
