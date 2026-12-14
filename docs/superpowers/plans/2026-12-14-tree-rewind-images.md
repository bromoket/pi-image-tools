# Image rewind implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans for inline execution. Track completion with the checkboxes.

**Goal:** Restore image attachments into Pi's composer when `/tree` selects a user message for editing.

**Architecture:** Capture the selected typed session entry before tree navigation and transfer its payloads only after the matching completion. Restore into the existing draft queue and widget. No host patch or renderer changes.

**Tech Stack:** Bun, TypeScript, Pi extension lifecycle hooks and UI API.

**Spec:** [Tree rewind design](../specs/2026-12-14-tree-rewind-images-design.md).

## Review focus

- Retain stable association of numbered tokens with their payloads, and append tokens for unmarked images.
- Don't restore on cancellation, a different navigation, a session switch, or a headless call.
- Do not overwrite text typed during a pending navigation.
- Delete and send use the existing attachment queue; a second submit does not resend images.
- Verify the live TUI rather than relying only on the synthetic event harness.

## Implementation

- [x] Add failing `test/tree-rewind-images.test.ts` tests at the extension boundary by registering `src/index.ts` on a test API. Verify two existing tokens and a missing token, image-only/legacy messages, text-only and reply nodes, cancellation/mismatch/new draft, and one-shot submit.
- [x] Run `bun test test/tree-rewind-images.test.ts`; see the missing restoration fail.
- [x] Implement `registerTreeRewindImages` in `src/tree-rewind-images.ts`. For the matched `session_tree` completion, rebuild draft text with missing tokens appended; call the existing draft/widget operations from `src/index.ts`. Clear pending state on start/shutdown and nonmatching events.
- [x] Rerun the focused test and `bun run check`; use a scratch session and PTY to navigate from a later reply to a synthetic multimodal prompt, inspect the restored draft, and capture the resend without a provider request. Check the original entry remains unchanged.
- [x] Review the diff and update README/CHANGELOG. Don't publish or replace files loaded by active sessions without separate authorization.

The initial tests reproduced the empty restored draft. A native Pi 1.10.0 `/tree` PTY run restored both distinct PNG payloads, and an extension intercepted them at the actual submit boundary before a provider could be called. The original session entries remained unchanged.
