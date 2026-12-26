import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { defineConfig } from 'vite';

/** Only for apps that show a shared link: the page never loads it. */
const NOT_KEPT = 'images/share.png';

/**
 * Adds the service worker to the built site, with the list of files to keep.
 * @returns {import('vite').Plugin}
 */
const offline = () => ({
  name: 'offline',
  apply: 'build',
  async writeBundle({ dir }) {
    const site = /** @type {string} */ (dir);
    const entries = await readdir(site, { recursive: true, withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile())
      .map((entry) => relative(site, join(entry.parentPath, entry.name)).split(sep).join('/'))
      .filter((file) => file !== NOT_KEPT && file !== 'sw.js')
      .sort();
    const source = await readFile(new URL('src/sw.js', import.meta.url), 'utf8');
    const hash = createHash('sha256').update(source);
    for (const file of files) hash.update(file).update(await readFile(join(site, file)));
    const addresses = files.map((file) => (file === 'index.html' ? './' : file));
    const worker = source
      .replace('__FILES__', JSON.stringify(addresses))
      .replace('__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 12)));
    await writeFile(join(site, 'sw.js'), worker);
  },
});

export default defineConfig({
  // Relative addresses, so that the site works under any path, as in GitHub Pages.
  base: './',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  plugins: [offline()],
});
