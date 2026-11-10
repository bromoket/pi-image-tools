import { buildNamespaceWrappedCommand, defaultCommandExists } from "../shell-environment.js";
import { defaultCommandRunner, MAX_BUFFER_BYTES, READ_TIMEOUT_MS, } from "./command-runner.js";
export { LIST_TYPES_TIMEOUT_MS } from "./command-runner.js";
/** Result returned when the provider's command is not installed. */
export function providerUnavailable() {
    return { available: false, image: null };
}
/** Result returned when the clipboard is available but holds no image. */
export function providerEmptyImage() {
    return { available: true, image: null };
}
/** Result returned when a provider successfully read an image. */
export function providerImageResult(bytes, mimeType) {
    return { available: true, image: { bytes, mimeType } };
}
/**
 * Shared `isAvailable` implementation for providers that delegate to an
 * external command whose presence is verified via `commandExists`.
 */
export function createCommandAvailabilityChecker(commandName, commandExists = defaultCommandExists) {
    return (context) => {
        try {
            return commandExists(commandName, context);
        }
        catch {
            return false;
        }
    };
}
/**
 * Maps a command read result to the standard unavailable/empty sentinel.
 * Returns `null` when the caller should continue processing the result.
 */
export function mapProviderReadFallback(result, requireNonEmptyStdout = true) {
    if (result.missingCommand) {
        return providerUnavailable();
    }
    const isEmpty = !result.ok || (requireNonEmptyStdout && result.stdout.length === 0);
    return isEmpty ? providerEmptyImage() : null;
}
/**
 * Parses a command's stdout — a newline-separated list of MIME types as
 * emitted by `wl-paste --list-types` / `xclip -t TARGETS -o` — into a
 * trimmed, non-empty list. Shared by the Linux command-based providers so
 * the parse chain is not duplicated per provider.
 */
export function parseMimeTypeList(stdout) {
    return stdout
        .toString("utf8")
        .split(/\r?\n/)
        .map((mimeType) => mimeType.trim())
        .filter((mimeType) => mimeType.length > 0);
}
/**
 * Base for macOS providers that read the clipboard via a namespace-wrapped
 * command (osascript/pngpaste). Encapsulates the commandRunner/commandExists
 * wiring, the command-availability check, and the shared read preamble
 * (namespace wrap -> run -> fallback), so concrete providers only describe
 * their command args and how to turn stdout into an image.
 */
export class NamespacedCommandProvider {
    commandName;
    capabilities;
    commandRunner;
    commandExists;
    isAvailableFn;
    constructor(capabilities, commandName, options = {}) {
        this.commandName = commandName;
        this.capabilities = capabilities;
        this.commandRunner = options.commandRunner ?? defaultCommandRunner;
        this.commandExists = options.commandExists ?? defaultCommandExists;
        this.isAvailableFn = createCommandAvailabilityChecker(this.commandName, this.commandExists);
    }
    isAvailable(context) {
        return this.isAvailableFn(context);
    }
    read(context) {
        const wrapped = buildNamespaceWrappedCommand(this.commandName, this.buildArgs(), context, this.commandExists);
        const result = this.commandRunner(wrapped.command, wrapped.args, {
            environment: context.environment,
            maxBuffer: MAX_BUFFER_BYTES,
            timeout: READ_TIMEOUT_MS,
        });
        const fallback = mapProviderReadFallback(result);
        if (fallback) {
            return fallback;
        }
        return this.readFromResult(result);
    }
}
/**
 * Base for Linux providers that read the clipboard via a fixed command (no
 * namespace wrapping). Provides the commandRunner field, an always-available
 * `isAvailable`, and a shared `runCommand` helper so concrete providers only
 * implement `read`.
 */
export class CommandRunnerProvider {
    capabilities;
    commandRunner;
    constructor(capabilities, options = {}) {
        this.capabilities = capabilities;
        this.commandRunner = options.commandRunner ?? defaultCommandRunner;
    }
    isAvailable(_context) {
        return true;
    }
    runCommand(command, args, context, timeout = READ_TIMEOUT_MS) {
        return this.commandRunner(command, args, {
            environment: context.environment,
            maxBuffer: MAX_BUFFER_BYTES,
            timeout,
        });
    }
}
