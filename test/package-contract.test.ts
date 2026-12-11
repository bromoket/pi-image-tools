import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from "bun:test";
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
test('the private fork uses host-owned peers and cannot reinstall a second Pi runtime', () => {
  assert.equal(pkg.repository.url, 'git+https://github.com/bromoket/pi-image-tools.git');
  for (const name of ['@earendil-works/pi-tui', '@earendil-works/pi-coding-agent']) {
    assert.equal(pkg.peerDependencies[name], '*');
    assert.equal(pkg.dependencies?.[name], undefined);
    assert.equal(pkg.devDependencies?.[name], undefined);
  }
  assert.equal(pkg.scripts.postinstall, undefined);
});

test('fork lifecycle marker cannot mistake the old upstream preview patch for the repaired renderer', () => {
  const src = readFileSync(new URL('../src/inline-user-preview.ts', import.meta.url), 'utf8');
  assert.match(src, /INLINE_PREVIEW_PATCH_VERSION = "bromoket-image-tools-cached-owner-v5"/);
});
