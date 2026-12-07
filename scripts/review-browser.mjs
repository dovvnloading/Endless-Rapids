// Browser discovery and DevTools startup checks shared by the real WebGL reviews.
import { constants } from 'node:fs';
import { access, readFile, stat } from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';

const BROWSERS = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];

export async function findReviewBrowser(env = process.env) {
  const explicit = env.CHROME_BIN?.trim();
  const names = explicit ? [explicit] : BROWSERS;
  const dirs = (env.PATH || '').split(delimiter).filter(Boolean);
  for (const name of names) {
    const paths = /[/\\]/.test(name) ? [resolve(name)] : dirs.map(dir => join(dir, name));
    for (const candidate of paths) {
      try {
        await access(candidate, constants.X_OK);
        if ((await stat(candidate)).isFile()) return candidate;
      } catch { /* Try the next installed browser. */ }
    }
  }
  if (explicit) throw Error('CHROME_BIN is not an executable browser: ' + explicit);
  throw Error('No executable Chrome or Chromium found on PATH; install one or set CHROME_BIN.');
}

export async function readReviewDebugPort(profile) {
  let raw;
  try {
    raw = await readFile(join(profile, 'DevToolsActivePort'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const first = raw.split(/\r?\n/, 1)[0].trim();
  if (!/^\d+$/.test(first)) return null;
  const port = Number(first);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
}
