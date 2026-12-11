import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, afterAll } from "bun:test";
import { fileURLToPath } from "node:url";

const EXTENSION_ROOT = fileURLToPath(new URL("..", import.meta.url));
const DEBUG_CONFIG = {
  shortcuts: {
    avoidBuiltinConflicts: false,
    suppressBuiltinConflictWarnings: false,
  },
};



async function withTempRoot(run) {
  const root = mkdtempSync(join(tmpdir(), "pi-image-tools-debug-"));
  try {
    await run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const { DebugLogger } = (await import("../src/debug-logger.ts") as any);

afterAll(() => {
});

test("disabled debug logger is a no-op and does not create debug artifacts", async () => {
  await withTempRoot(async (root) => {
    const logger = DebugLogger.create({ ...DEBUG_CONFIG, debug: false }, { extensionRoot: root });

    logger.log("disabled", { apiKey: "secret" });
    await logger.flush();

    assert.equal(existsSync(join(root, "debug")), false);
  });
});

test("enabled debug logger writes on flush and redacts secret fields", async () => {
  await withTempRoot(async (root) => {
    const logger = DebugLogger.create({ ...DEBUG_CONFIG, debug: true }, { extensionRoot: root });

    assert.equal(logger.log("preview", {
      apiKey: "secret-key",
      nested: { token: "secret-token", safe: "visible" },
    }), undefined);
    assert.equal(existsSync(join(root, "debug")), false, "write should be scheduled asynchronously");
    await logger.flush();

    const logContent = readFileSync(join(root, "debug", "debug.log"), "utf-8");
    assert.match(logContent, /"event":"preview"/);
    assert.match(logContent, /"apiKey":"\[REDACTED\]"/);
    assert.match(logContent, /"token":"\[REDACTED\]"/);
    assert.match(logContent, /"safe":"visible"/);
    assert.doesNotMatch(logContent, /secret-key|secret-token/);
  });
});

test("debug logger swallows filesystem failures", async () => {
  await withTempRoot(async (root) => {
    writeFileSync(join(root, "debug"), "not a directory", "utf-8");
    const logger = DebugLogger.create({ ...DEBUG_CONFIG, debug: true }, { extensionRoot: root });

    assert.doesNotThrow(() => logger.log("write-fails", { password: "secret" }));
    await assert.doesNotReject(() => logger.flush());
  });
});
