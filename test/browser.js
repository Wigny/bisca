// What the tests of the built page share.
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const SITE = 'http://localhost/';
export const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

/** @param {string[]} [args] */
export const launch = (args = []) => {
  const executablePath = process.env.CHROMIUM_PATH;
  return chromium.launch(executablePath ? { executablePath, args } : { channel: 'chrome', args });
};

/** Answers with a file of the built site. */
export const serve = async (route) => {
  const path = new URL(route.request().url()).pathname.slice(1) || 'index.html';
  const file = fileURLToPath(new URL(`../dist/${path}`, import.meta.url));
  await route.fulfill({ body: await readFile(file), contentType: TYPES[extname(file)] });
};

export const button = (page, name) => page.getByRole('button', { name, exact: true });
