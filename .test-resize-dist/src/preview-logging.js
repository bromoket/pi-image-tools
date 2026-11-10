import { getErrorMessage } from "./errors.js";
/**
 * Best-effort debug logging for Pi preview code.
 *
 * `DebugLogger.log` already swallows its own failures, and `getErrorMessage`
 * never throws, so callers need no try/catch guard. Consolidating the call
 * here keeps both preview renderers consistent and avoids duplicated guards.
 */
export function logPreviewEvent(logger, event, fields = {}) {
    logger?.log(event, fields);
}
/**
 * Best-effort debug logging for a caught error inside a Pi event handler.
 */
export function logPreviewHandlerError(logger, event, error) {
    logPreviewEvent(logger, event, { error: getErrorMessage(error) });
}
