<div align="center">

# 🖼️ pi-image-tools

**Paste images into [Pi](https://github.com/earendil-works/pi) like a chat app: numbered `[Image #N]` tokens,
a live thumbnail strip above the composer, and fast inline previews that stay put while you scroll.**

[![CI](https://github.com/bromoket/pi-image-tools/actions/workflows/ci.yml/badge.svg)](https://github.com/bromoket/pi-image-tools/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/bromoket/pi-image-tools?sort=semver)](https://github.com/bromoket/pi-image-tools/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Pi extension](https://img.shields.io/badge/Pi-extension-7aa2f7)](https://github.com/earendil-works/pi)
[![Bun](https://img.shields.io/badge/tested%20with-Bun-f9f1e1?logo=bun&logoColor=black)](https://bun.sh)
![Platforms](https://img.shields.io/badge/platforms-Linux%20%7C%20macOS%20%7C%20Windows%20%7C%20WSL2-555)

<img src="docs/img/draft-strip.png" alt="Three pasted images previewed as thumbnails with [Image #1] to [Image #3] labels above the Pi composer" width="900">

<sub>Three pasted images, each with its token in the draft, previewed before sending.</sub>

</div>

---

> [!NOTE]
> This is a standalone continuation of [**MasuRii/pi-image-tools**](https://github.com/MasuRii/pi-image-tools)
> (MIT), based on its v1.4.0. Everything MasuRii built is still here; this repository adds the draft
> workflow, the rendering performance work and the fixes listed under [What's new](#-whats-new-compared-with-upstream).
> See [Credits](#-credits) for everyone whose work this builds on.

## ✨ Features

| | Feature | What you get |
|---|---|---|
| 📋 | **Paste what you see** | One shortcut attaches the clipboard image. If the clipboard holds text instead, it pastes the text, so the shortcut is safe to use for everything. |
| 🔢 | **Numbered atomic tokens** | Each image becomes an `[Image #N]` token drawn in an accent colour. The cursor treats it as one character; Backspace removes token *and* image; undo brings both back. |
| 📝 | **Compact text pastes** | A paste that would take three or more rows, or a single line that wraps, becomes Pi's `[paste #N +L lines]` / `[paste #N C chars]` marker in the same accent colour. One Backspace removes it, and the full text is sent with your message. |
| 🎞️ | **Draft image strip** | Thumbnails of every image in the current draft, side by side with their labels, directly above the composer. Delete a token and its thumbnail goes; overflow shows `+N more`. |
| 🎯 | **Images follow their tokens** | Delete `[Image #1]` from three and the model receives exactly #2 and #3, renumbered to match what it sees. |
| ⚡ | **Fast inline previews** | Sent images render inline in the chat. Image objects and rendered lines are cached per width, and oversized images are downscaled once in Pi's worker, so scrolling does not re-upload pixels. |
| 🧭 | **Scroll-safe rendering** | Previews keep their column in narrowed fullscreen panes (Atelier split view), and never hide or swallow clicks on **Jump to latest message**. |
| 🧩 | **Plays well with others** | No editor or footer replacement and no global patches: works with Pi's editor, Atelier and Zentui. |
| 🖥️ | **Cross-platform clipboard** | Wayland, X11, WSLg, macOS and Windows readers with automatic fallbacks; BMP/TIFF clipboard images are transcoded to PNG. |
| 🛡️ | **Safe by default** | Allowlisted helper commands only, a payload size limit, no slash commands, configuration that survives `pi update`, and debug logging off by default. |

<div align="center">
<img src="docs/img/jump-indicator.png" alt="The Jump to latest message indicator stays visible above inline images" width="900">
<br><sub>Inline images are cropped one row short of the <b>Jump to latest message</b> label instead of covering it.</sub>
</div>

## 🚀 Install

```bash
pi install git:github.com/bromoket/pi-image-tools          # follow main
pi install git:github.com/bromoket/pi-image-tools@v1.7.0   # or pin a release
```

Pi provides `@earendil-works/pi-tui` and `@earendil-works/pi-coding-agent` at runtime; this package only
declares them as peers. Do not install or bundle separate copies: two TUI registries make partially
scrolled images disappear.

<details>
<summary>Manual install (extension folder)</summary>

Copy or clone the repository to `~/.pi/agent/extensions/pi-image-tools` (or `$PI_CODING_AGENT_DIR/extensions/…`)
for every project, or `.pi/extensions/pi-image-tools` for one project. Pi discovers it on the next start.
</details>

## 🎬 Usage

1. Copy an image anywhere: a screenshot, a browser image, a file manager image.
2. Press the paste shortcut (`ctrl+alt+v` by default; see [Shortcuts](#shortcuts)). An `[Image #1]` token appears
   at the cursor and its thumbnail appears above the composer.
3. Keep typing, paste more, move tokens around, or delete them. The strip follows the text.
4. Send. The model receives the images in token order, and each one is previewed inline in the chat.

To edit an earlier prompt, select its user message in `/tree` or `/fork` (or press Escape twice). With an empty
composer, the text and images return as an editable draft with the same numbered tokens and previews, and text
you pasted returns as its `[paste #N …]` marker. Older prompts without tokens get one per attachment. A draft
already in the composer is left alone. Paste markers are known for prompts sent since Pi started; an older
prompt's paste comes back as plain text.

## 🖥️ Terminal and platform support

**Previews** use Pi's own image support plus optional Sixel:

| Terminal | Inline previews | Draft thumbnails |
|---|---|---|
| Kitty graphics terminals (kitty, Ghostty, WezTerm) | ✅ native | ✅ side by side |
| iTerm2 inline images | ✅ native | labels only |
| Windows Terminal and other Sixel terminals | ✅ through Sixel when a converter is present* | labels only |
| Anything else | text placeholder | labels only |

<sub>* Linux: `img2sixel` on `PATH` (Debian/Ubuntu `libsixel-bin`, Arch `libsixel`). Windows: an installed
PowerShell `Sixel` module. Nothing is installed automatically.</sub>

**Clipboard** readers, tried in order:

| Platform | Readers | Notes |
|---|---|---|
| Linux (Wayland) | `wl-paste` → native module | Install `wl-clipboard` |
| Linux (X11) | `xclip` → native module | Install `xclip` |
| WSL2 (WSLg) | `wl-paste` → native module | Windows images arrive as `image/bmp`; install ImageMagick so they are converted to PNG |
| macOS | `pngpaste` → `osascript` → native module | `brew install pngpaste` is the fastest path |
| Windows | native module → PowerShell `System.Windows.Forms` | Works out of the box |
| Termux / headless | — | Needs a graphical session |

## ⚙️ Configuration

Configuration lives at the agent-directory root, so package updates never erase it:

```text
~/.pi/agent/pi-image-tools.json          ($PI_CODING_AGENT_DIR/pi-image-tools.json when set)
```

```json
{
  "enabled": true,
  "debug": false,
  "shortcuts": {
    "pasteImage": ["ctrl+alt+v"],
    "avoidBuiltinConflicts": true,
    "suppressBuiltinConflictWarnings": true
  },
  "pasteCollapse": {
    "enabled": true,
    "minRows": 3,
    "singleLineMinRows": 2
  }
}
```

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Turn the extension off without uninstalling it. |
| `debug` | `false` | Append diagnostics to `debug/debug.log` in the package directory (redacted, asynchronous). |
| `shortcuts.pasteImage` | platform default | One shortcut or a list; `[]` disables the shortcut. |
| `shortcuts.avoidBuiltinConflicts` | `true` | Skip any configured shortcut that Pi already uses. |
| `shortcuts.suppressBuiltinConflictWarnings` | `true` | Same mechanism, for silencing Pi's startup conflict warning. |
| `pasteCollapse.enabled` | `true` | Collapse smaller text pastes into a marker. `false` keeps Pi's own rule only (above 10 lines or 1,000 characters); markers are still coloured. |
| `pasteCollapse.minRows` | `3` | Collapse a paste that takes at least this many rows at the composer's width (integer, at least 2). |
| `pasteCollapse.singleLineMinRows` | `2` | Collapse a single-line paste once it wraps to this many rows (integer, at least 2). |

A `config.json` in the package directory is still read as a legacy fallback. Changes apply on the next
start or `/reload`.

| Environment variable | Default | Meaning |
|---|---|---|
| `PI_IMAGE_TOOLS_MAX_IMAGE_BYTES` | `20971520` (20 MB) | Largest image accepted for attachment, caching or preview conversion |
| `PI_IMAGE_TOOLS_RECENT_CACHE_DIR` | `<tmp>/pi-image-tools/recent-cache` | Where pasted images are cached |
| `PI_IMAGE_TOOLS_RECENT_DIRS` | platform screenshot folders | Semicolon-separated folders for the recent-image backend |

### Shortcuts

<details>
<summary>Choosing and debugging shortcuts</summary>

- `pasteImage` accepts `"ctrl+alt+v"` or `["ctrl+alt+v", "alt+v", "f8"]`.
- When it is omitted, a non-conflicting default is used; if you disable or rebind Pi's own
  `app.clipboard.pasteImage`, that key is handed back to this extension automatically.
- With conflict avoidance on, shortcuts Pi already uses (for example `ctrl+p`) are simply not registered,
  so Pi has nothing to warn about. With both options off, Pi resolves conflicts itself; reserved Pi
  shortcuts can never be taken by an extension. Free one in `~/.pi/agent/keybindings.json` first.
- Terminals, tmux, SSH or the OS may swallow complex chords such as `ctrl+shift+alt+v`. If a shortcut does
  nothing, try `ctrl+alt+v`, `alt+p` or a function key.
</details>

<details>
<summary>Recent-image locations (integration backend)</summary>

The recent-image backend is kept for integrations; there is no picker command. It searches the paste cache
first, then:

- **Linux:** `~/Pictures/Screenshots`, then screenshot-like names in `~/Pictures`, `~/Downloads`, `~/Desktop`
- **macOS:** screenshot-like names in `~/Desktop`, `~/Downloads`, then `~/Pictures/Screenshots`, `~/Pictures`
- **Windows:** `~/Pictures/Screenshots`, `~/OneDrive/Pictures/Screenshots`, screenshot-like names in `~/Desktop`

Formats: PNG, JPEG, WebP, GIF, BMP.
</details>

## 🔬 How it works

<details>
<summary>Rendering internals, for the curious</summary>

- **Tokens.** The live editor *instance's* `segment()` is wrapped, the same mechanism pi-tui uses for
  `[paste #N]` markers. That makes `[Image #N]` atomic and coloured without replacing the editor class or
  patching prototypes. Look-alike text you type yourself stays plain.
- **Draft strip.** An above-editor widget, re-registered on each paste so it sits directly above the
  composer. Each image is downscaled once in Pi's resize worker; thumbnail-sized images draw in the same
  frame, larger ones show `loading` until ready. Thumbnails are at most 24 × 5 cells.
- **Inline previews.** Up to three images per message. `Image` instances and rendered lines are cached per
  width, so repaints do not re-transmit graphics. Protocol rows (Kitty, iTerm2, Sixel) are never cut by
  width fitting.
- **Viewport care.** In narrowed fullscreen panes a top-clipped Kitty image is re-anchored before Atelier's
  overlay composition. On the bottom row, an image is cropped one row short of the
  *Jump to latest message* label, and lifted out while the label draws when it only shares the row. The
  hook is instance-local, obtains TUI access through an empty widget, and is disposed with the session.
- **Safety.** Clipboard and transcode helpers run from an allowlist with no shell interpolation; payloads over
  the size limit are rejected before attachment, caching or conversion.
</details>

## 🆕 What's new compared with upstream

| Version | Highlights |
|---|---|
| **1.7.0** | Standalone repository with CI, CodeQL, Dependabot, tagged releases and a protected `main`; test suite ported to TypeScript on Bun. |
| **1.6.1** | Images never cover or block the fullscreen **Jump to latest message** indicator. |
| **1.6.0** | Draft image strip: thumbnails with `[Image #N]` labels above the composer, following edits, undo and submit. |
| **1.5.0** | Numbered atomic `[Image #N]` tokens in an accent colour; images follow their own tokens (fixes the wrong image being sent after deleting one). |
| **1.4.1** | Cached native images and lines, one-time worker downscaling, Atelier split-pane recovery, text fallback when the clipboard has no image, configuration at the agent root, no slash commands, host-owned Pi peers. |

Full history, including MasuRii's releases up to 1.4.0, is in [CHANGELOG.md](CHANGELOG.md).

## 🩺 Troubleshooting

| Symptom | Fix |
|---|---|
| "No image found in clipboard" | Copy the image itself, not a file path; on Linux use a graphical session |
| Linux paste does nothing | Install `wl-clipboard` (Wayland) or `xclip` (X11) |
| WSL paste fails with `image/bmp` | Install ImageMagick (`magick` or `convert`) |
| No inline preview | Your terminal needs Kitty graphics, iTerm2 images or Sixel; otherwise only labels show |
| Sixel warning on start | Install `img2sixel` (Linux) or the PowerShell `Sixel` module (Windows), then restart Pi |
| Shortcut ignored | See [Shortcuts](#shortcuts); try a simpler chord |

## 🛠️ Development

```bash
bun install
bun run check        # typecheck + tests
bun test             # tests only
```

Pull requests are welcome. CI runs the same `bun run check` on Linux, macOS and Windows. Please report
security issues privately as described in [SECURITY.md](SECURITY.md).

## 🙏 Credits

- **[MasuRii](https://github.com/MasuRii)**: original author of [pi-image-tools](https://github.com/MasuRii/pi-image-tools)
  (clipboard providers, Sixel pipeline, recent-image cache, configuration). This repository continues from
  its v1.4.0 under the MIT license.
- **Upstream contributors:** [@codeviking428](https://github.com/codeviking428) (WSL/BMP transcoding,
  [MasuRii#9](https://github.com/MasuRii/pi-image-tools/pull/9)),
  [@gaodes](https://github.com/gaodes) (macOS shortcut conflict report,
  [MasuRii#8](https://github.com/MasuRii/pi-image-tools/issues/8)),
  [@danielcherubini](https://github.com/danielcherubini) (built-in paste shortcut report).
- **[earendil-works/pi](https://github.com/earendil-works/pi)**: Pi and pi-tui, whose image components,
  resize worker and editor segments this extension builds on.
- **Integrations tested against:** [pi-atelier](https://github.com/michaelmjhhhh/pi-atelier) by michaelmjhhhh
  and [pi-zentui](https://github.com/lmilojevicc/pi-zentui) by lmilojevicc.
- **Tools used at runtime when present:** [@mariozechner/clipboard](https://www.npmjs.com/package/@mariozechner/clipboard),
  [wl-clipboard](https://github.com/bugaevc/wl-clipboard), [xclip](https://github.com/astrand/xclip),
  [pngpaste](https://github.com/jcsalterego/pngpaste), [libsixel](https://github.com/saitoha/libsixel),
  [ImageMagick](https://imagemagick.org) and the PowerShell [Sixel](https://github.com/trackd/Sixel) module.

## 📄 License

[MIT](LICENSE). Original work © 2026 MasuRii; changes in this repository © 2026 bromoket.
