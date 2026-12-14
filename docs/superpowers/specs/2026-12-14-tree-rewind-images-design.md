# Restore image attachments when rewinding a Pi session

When `/tree` selects a user message, Pi leaves that message on the old branch and restores its text to the composer. `pi-image-tools` will restore its actual images into the existing draft queue at the same time. Existing numbered tokens keep their positions and map to the original payloads; images without tokens get visible tokens appended in attachment order, including image-only prompts. Editing or deleting tokens keeps its usual behavior. Resending happens only on user submission.

Only a successful tree navigation in an interactive session can restore a draft. An existing nonblank draft wins, even if it appeared while navigation was pending. Never write session history, touch the system clipboard, or alter reply-node navigation, text-only messages, or `/fork` as part of this fix.

## Approaches

- **Chosen: use Pi's tree lifecycle hooks.** Capture the selected user entry before navigation and restore its payloads only after the matching completion. Use the existing draft queue and UI APIs, with no host patch or renderer changes.
- Pi core could expose attachments in its native navigation result, but would also need a draft attachment UI or an integration contract. That would be a larger change for this harness-specific composer and would need to ship upstream first.

Verify the actual Pi 1.10.0 `/tree` composer with synthetic images and no model calls. Test cancellation, concurrent draft edits, image-only and older unmarked messages, and the normal send/delete mapping. A disappearance of previews for earlier messages retained on the active path is a separate issue if reproduced.
