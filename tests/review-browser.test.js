import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { tmpdir } from 'node:os';
import { findReviewBrowser, readReviewDebugPort } from '../scripts/review-browser.mjs';

test('review browser supports an explicit executable and Chrome/Chromium PATH discovery', async () => {
  const root = await mkdtemp(join(tmpdir(), 'rapids-browser-test-'));
  try {
    const first = join(root, 'first'), second = join(root, 'second');
    await mkdir(first); await mkdir(second);
    const chromium = join(first, 'chromium'), chrome = join(second, 'google-chrome');
    await writeFile(chromium, '#!/bin/sh\n', { mode: 0o755 });
    const env = { PATH: [first, second].join(delimiter) };
    assert.equal(await findReviewBrowser(env), chromium);
    await writeFile(chrome, '#!/bin/sh\n', { mode: 0o755 });
    assert.equal(await findReviewBrowser(env), chrome);
    assert.equal(await findReviewBrowser({ ...env, CHROME_BIN: chromium }), chromium);
    assert.equal(await findReviewBrowser({ ...env, CHROME_BIN: 'chromium' }), chromium);
    await assert.rejects(findReviewBrowser({ ...env, CHROME_BIN: 'missing-browser' }), /CHROME_BIN/);
    await assert.rejects(findReviewBrowser({ PATH: root }), /No executable Chrome or Chromium/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('review DevTools readiness rejects incomplete and invalid port files', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rapids-port-test-'));
  const file = join(profile, 'DevToolsActivePort');
  try {
    assert.equal(await readReviewDebugPort(profile), null);
    for (const value of ['', '0', '-1', '65536', 'not-ready', '123abc', '12.5']) {
      await writeFile(file, value);
      assert.equal(await readReviewDebugPort(profile), null);
    }
    await writeFile(file, '9222\n/devtools/browser/example\n');
    assert.equal(await readReviewDebugPort(profile), 9222);
  } finally { await rm(profile, { recursive: true, force: true }); }
});
