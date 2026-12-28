// @ts-check
/**
 * @file What the MCP server keeps between runs, as the browser does for the page:
 * who it is, for its seat to wait for it, and the last table, to go back to it. All is
 * done at once, as a deal must be saved before anything of it is sent.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** @typedef {import('../session.js').SavedSession} SavedSession */

/**
 * site: the page in the link of the table.
 * @typedef {{ role: 'host', site: string, room: string, session: SavedSession }
 *   | { role: 'guest', site: string, room: string, host: string, name: string, deals: import('../deal.js').SavedDeal[] }} SavedTable
 */

function dataFolder() {
  const { BISCA_DATA, XDG_DATA_HOME, LOCALAPPDATA } = process.env;
  if (BISCA_DATA) return BISCA_DATA;
  if (process.platform === 'win32') return join(LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'bisca');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'bisca');
  return join(XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'bisca');
}

/** @param {unknown} error */
const codeOf = (error) => /** @type {NodeJS.ErrnoException} */ (error).code;

/** @param {number} pid */
function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Someone else's process.
    return codeOf(error) === 'EPERM';
  }
}

export class Storage {
  /** @param {string} [folder] */
  constructor(folder = dataFolder()) {
    /** @readonly */ this.folder = folder;
    /** @type {boolean | null} Null until it is asked. */
    this.claimed = null;
  }

  /** @param {string} file */
  path(file) {
    return join(this.folder, file);
  }

  /**
   * Whether what is kept is ours to use: two servers at once would be the same person,
   * so only the first to need it has it, until it ends.
   * @returns {boolean}
   */
  claim() {
    try {
      this.claimed ??= this.lock();
    } catch (error) {
      console.error('Nothing will be kept:', error);
      this.claimed = false;
    }
    return this.claimed;
  }

  /** @returns {boolean} */
  lock() {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    for (let tries = 0; tries < 2; tries++) {
      try {
        writeFileSync(this.path('lock'), String(process.pid), { flag: 'wx' });
        return true;
      } catch (error) {
        if (codeOf(error) !== 'EEXIST') throw error;
      }
      const owner = Number(this.read('lock'));
      if (owner && running(owner)) return false;
      rmSync(this.path('lock'), { force: true });
    }
    return false;
  }

  /** Lets another server have it. */
  release() {
    if (this.claimed) rmSync(this.path('lock'), { force: true });
    this.claimed = null;
  }

  /**
   * @param {string} file
   * @returns {string | null} Null if it is not there.
   */
  read(file) {
    try {
      return readFileSync(this.path(file), 'utf8');
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return null;
      throw error;
    }
  }

  /**
   * Never leaves half a file. Does nothing if what is kept is another server's.
   * @param {string} file
   * @param {string | null} text Null removes it.
   */
  write(file, text) {
    if (!this.claim()) return;
    try {
      if (text === null) return rmSync(this.path(file), { force: true });
      writeFileSync(this.path(`${file}.new`), text, { mode: 0o600 });
      renameSync(this.path(`${file}.new`), this.path(file));
    } catch (error) {
      console.error('Could not save:', error);
    }
  }

  /** @returns {SavedTable | null} */
  table() {
    if (!this.claim()) return null;
    try {
      return JSON.parse(this.read('table.json') ?? 'null');
    } catch (error) {
      console.error('Could not read the last table:', error);
      return null;
    }
  }

  /** @param {SavedTable | null} table */
  saveTable(table) {
    this.write('table.json', table && JSON.stringify(table));
  }
}
