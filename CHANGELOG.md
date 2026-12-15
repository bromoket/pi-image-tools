# Changelog

## [Unreleased]

### Added
- Compact text pastes: a paste that takes three or more rows at the composer's width, or a single line that wraps, becomes Pi's own `[paste #N …]` marker instead of only pastes above 10 lines or 1,000 characters. Live paste markers are drawn in the image-token accent colour. Pi's cleaning, submit-time expansion, undo and one-key deletion are reused unchanged; `pasteCollapse` in the configuration tunes or turns it off.

### Fixed
- Rewinding with `/fork` (or double Escape set to fork) lost the selected message's images: the markers came back as plain text and the message was resent without them. Pi reloads extensions for the new session and writes the text only after `session_start`, so the draft now crosses the reload and its images are queued before Pi's write; markers for unmarked attachments are added once the composer holds the text Pi restored.
- Rewinding to a message sent with pasted text (`/tree` or `/fork`) now restores each paste as its `[paste #N …]` marker instead of dumping the expanded block into the composer. The editor records which pastes a submitted text referenced; the restore reuses Pi's paste store, so expansion on submit, undo and one-key deletion are unchanged. Only messages sent in the running Pi process are known; after a restart a rewound paste comes back expanded, as before.
- Selecting an earlier user message in `/tree` now restores its image attachments to an empty composer, not just its text. Existing image tokens keep their placement; older unmarked attachments and image-only prompts get numbered tokens. This does not change the original branch or overwrite a draft already in the composer.

## [1.7.0] - 2026-12-11

### Changed
- Standalone repository (continuing MasuRii/pi-image-tools v1.4.0): rewritten README with credits, CI on Linux, macOS and Windows, CodeQL, Dependabot for Bun and GitHub Actions, a protected `main`, private vulnerability reporting and tag-driven GitHub releases.
- Test suite ported from Node `node --test` JavaScript to TypeScript on Bun; `bun run check` typechecks sources and tests.

## [1.6.1] - 2026-12-05

### Fixed
- Chat images covered the fullscreen **"Jump to latest message"** indicator: terminals draw graphics above text, and pi-tui composites the label as text on the viewport's bottom row. An image reaching that row and overlapping the label is now cropped (source rect) to end one row above it, composing with any existing crop. pi-tui also dropped the indicator whenever its row held any image; such an image is now lifted out while the label is drawn and put back at its own column. Both run in the existing instance-level scroll-indicator hook; the full image returns once the indicator goes away.

## [1.6.0] - 2026-12-05

### Added
- Draft image strip: every image pasted into the current draft is previewed before sending, as side-by-side thumbnails with matching `[Image #N]` labels, directly above the composer (below the status line). Deleting a token hides its thumbnail, undo restores it, and submit or a new session clears the strip. Thumbnails are downscaled once per image in Pi's resize worker; overflow is summarised as `+N more`; non-Kitty terminals get a label line.

## [1.5.0] - 2026-12-05

### Changed
- Pasted images insert numbered `[Image #N]` tokens instead of the unnumbered `[󰈟 Image Attached]`. Numbers are stable while editing (deleting #1 keeps #2), restart at 1 for a fresh draft, and are renumbered 1..k in the sent text to match the attachment order the model receives.
- Live tokens are drawn in bold sky blue, so they stand apart from typed text (look-alike text stays plain).
- Each token is one atomic unit in the composer: the cursor moves over it as one character and never lands inside the label; Backspace/Delete remove the whole token, and the image goes with it. Implemented by wrapping the live editor *instance's* `segment()` (the mechanism pi-tui uses for `[paste #N]` markers); no global prototype or editor-factory replacement, works with Pi's, Atelier's and Zentui-wrapped editors.

### Fixed
- Deleting a middle image marker attached the wrong images (the first N queued were sent). Images now follow their own markers.

## [1.4.1] - 2026-11-13

### Fixed
- Reuse native `Image` instances and width-keyed rendered lines, and resize oversized previews once in Pi's worker, avoiding repeat terminal uploads/decodes.
- Recover top-clipped Kitty images in narrowed fullscreen panes before scroll-indicator/Atelier overlay composition; preserve sidebar text and leave full-width native cropping untouched.
- Declare Pi runtime libraries as host-owned peers and remove the legacy postinstall patch hook, preventing duplicate TUI registries.
- Fall back to ordinary clipboard text when the configured image paste shortcut receives no image.

### Changed
- Store configuration at the Pi agent root so package updates cannot erase it.
- Register no slash commands; use paste-what-you-see shortcuts only.
- Track the private fork and ignore generated test output instead of committing compiler artifacts.

## [1.4.0] - 2026-07-03

### Added
- Added an `enabled` config toggle to disable the extension without uninstalling. ([7c176b9](https://github.com/MasuRii/pi-image-tools/commit/7c176b9402e0681f23e91258fde4b5f8139aa14d))

### Changed
- Widened Pi peer dependency ranges to 0.80 and added security dependency overrides. ([04f6847](https://github.com/MasuRii/pi-image-tools/commit/04f6847f3d29f50c63d5b069293b2dbff2f7bc64))
- Extracted a shared provider base class and preview logging to reduce duplication. ([7c176b9](https://github.com/MasuRii/pi-image-tools/commit/7c176b9402e0681f23e91258fde4b5f8139aa14d))

### Fixed
- Restricted clipboard and transcode commands to an allowlist to prevent command injection. ([27c9a0b](https://github.com/MasuRii/pi-image-tools/commit/27c9a0b7f549bb248ff2544243c5f0dc7299b562))

## [1.3.1] - 2026-06-16

### Fixed
- Default paste-image shortcuts now avoid Pi built-in shortcut conflicts on all platforms, including macOS. Previously macOS defaulted to overriding Pi's built-in `ctrl+v` image paste binding and printed a startup conflict warning. (reported by @gaodes in [#8](https://github.com/MasuRii/pi-image-tools/issues/8))
- Transcode clipboard images that arrive in MIME types model providers reject (most notably `image/bmp` from WSLg's Wayland clipboard bridge for Windows clipboard images, and `image/tiff` from some macOS sources) into PNG via ImageMagick before attaching them. Previously, pasting a Windows screenshot inside WSL produced an `Unknown image type: image/bmp` error from the model provider that blocked the message from being sent. (contributed by @codeviking428 in [#9](https://github.com/MasuRii/pi-image-tools/pull/9))

## [1.3.0] - 2026-06-01

### Added
- Added a provider registry for platform-specific clipboard readers.
- Added macOS `pngpaste` and `osascript` clipboard fallbacks.
- Added an inline preview queue and chat component for user image previews.

### Changed
- Deferred preview, clipboard, and recent-image module loading from the extension entrypoint.
- Made shortcut conflict defaults platform-aware.
- Updated Pi peer dependency ranges and the optional clipboard dependency for 0.78-compatible runtimes.

### Fixed
- Improved shell and session handling for clipboard command providers.

## [1.2.1] - 2026-05-26

### Changed
- Widened `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui` peer dependency ranges to `^0.74.0 || ^0.75.0`.

## [1.2.0] - 2026-05-22

### Added
- Added Linux Sixel previews through `img2sixel` detection and conversion when the converter is available on `PATH`.
- Added asynchronous image preview conversion so user-message previews can fall back without blocking the TUI.

### Changed
- Updated Pi peer dependencies and runtime imports to the `@earendil-works` scope.
- Improved preview setup diagnostics so missing Sixel converters report actionable fallback warnings.

### Fixed
- Hardened debug logging with redaction and asynchronous file writes while keeping logging disabled by default.

## [1.1.0] - 2026-05-03

### Added
- Added centralized image MIME, image-size, PowerShell, and error utilities used by clipboard, preview, attachment, and recent-image flows.
- Added size-limit enforcement for image attachments, recent-cache writes, recent-image loads, and Sixel preview conversion through `PI_IMAGE_TOOLS_MAX_IMAGE_BYTES`.

### Changed
- Reworked recent-image caching to use an extension-owned cache directory with safe pruning that preserves user files.
- Reworked Sixel preview rendering to use an existing PowerShell `Sixel` module only, normalize converter output into complete terminal sequences, and fall back to native previews with actionable warnings.
- Reworked terminal image width resolution to honor Pi project/global `terminal.imageWidthCells` settings with a documented default fallback.

### Fixed
- Prevented extension debug logging from writing terminal output; debug events now remain file-based and disabled by default.
- Preserved Sixel, Kitty, and iTerm inline image protocol rows during preview width fitting.

## [1.0.11] - 2026-04-25

### Changed
- Avoid Pi's built-in image paste shortcut by default while preserving the previous primary shortcut when users disable or rebind `app.clipboard.pasteImage` (thanks to @danielcherubini for reporting this in PR #3).
- Replaced the placeholder `enabled` config with validated `debug`, explicit `shortcuts.pasteImage`, configurable built-in conflict avoidance, and built-in warning suppression settings.
- Removed obsolete packaged README image assets now that the README uses a GitHub-hosted image.

## [1.0.9] - 2026-04-01

### Changed
- Updated README image to use HTML tag for better npm display compatibility
- Added npm keywords for improved package discoverability
- Added Related Pi Extensions cross-linking section to README

## [1.0.8] - 2026-04-01

### Changed
- Updated `@mariozechner/pi-coding-agent` and `@mariozechner/pi-tui` peer dependencies to ^0.64.0

## [1.0.7] - 2026-03-23

### Changed
- Updated `@mariozechner/pi-coding-agent` and `@mariozechner/pi-tui` peer dependencies to ^0.62.0

## [1.0.6] - 2026-03-12

### Changed
- Updated AWS SDK client-bedrock-runtime to 3.1005.0

## [1.0.5] - 2026-03-12

### Changed
- Updated AWS SDK client-bedrock-runtime to 3.1005.0

## [1.0.4] - 2026-03-07

### Added
- Added Linux clipboard image support via `wl-paste` and `xclip` fallback readers.
- Added Linux and macOS default recent-image discovery locations so the recent picker works beyond Windows.
- Added non-Windows image paste shortcuts including `Ctrl+V` in addition to the existing alternate bindings.

### Changed
- Updated README documentation to reflect current cross-platform support, clipboard backends, recent-image discovery behavior, and inline preview details.

### Fixed
- Removed the Windows-only extension gate so supported non-Windows platforms can register commands and shortcuts.
- Preserved Kitty and iTerm inline image protocol rows during preview width fitting, alongside the existing Sixel-safe handling.
- Improved clipboard reader error handling so unsupported environments report missing backends more clearly.

## [1.0.3] - 2026-03-04

### Fixed
- Use absolute GitHub raw URL for README image to fix npm display

## [1.0.2] - 2026-03-04

### Changed
- Rewrote README.md with professional documentation standards
- Added comprehensive feature documentation, configuration reference, and usage examples

## 1.0.0

- Standardized repository layout to `src/` + root shim entrypoint.
- Added TypeScript/Bundler project config, package metadata, and publish whitelist.
- Added standard docs, license, and initial runtime config files.
