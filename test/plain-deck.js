// Stands for secret-deck where many deals have to be quick: the same API, with the
// cards open in one place for all players, and nothing to send. Not a test file itself.
import { makeDeck, shuffle } from '../src/game/rules.js';

export const TOLD = 'told';
export const OTHER_VERSION = 'other version';
export const TOLD_APART = 'told apart';
export const SENT_APART = 'sent apart';

/** Set it for the decks to be the same every time. */
export const chance = { random: Math.random };

const tables = new Map();

const newTable = (players) => ({
  order: shuffle([...makeDeck().keys()], chance.random),
  said: Array.from({ length: players }, () => []),
  /** By place and player, who showed them the card. */
  shown: Array.from({ length: 40 }, () => Array.from({ length: players }, () => new Set())),
  decks: [],
  finished: new Set(),
});

export class SecretDeck {
  constructor(id, cards, players, me, onChange) {
    if (!tables.has(id)) tables.set(id, newTable(players));
    Object.assign(this, { players, me, onChange, table: tables.get(id), ready: true, broken: null });
    this.table.decks.push(this);
  }

  sees(player, place) {
    const from = this.table.shown[place][player];
    return from.size === this.players - 1 || from.has('seer');
  }

  cardAt(place) {
    return this.sees(this.me, place) ? this.table.order[place] : null;
  }

  reveal(place, to) {
    const from = this.sees(this.me, place) ? 'seer' : this.me;
    let changed = false;
    this.table.shown[place].forEach((seers, player) => {
      if (player === this.me || (to !== 'all' && to !== player) || seers.has(from)) return;
      seers.add(from);
      changed = true;
    });
    if (changed) this.tell();
  }

  finish() {
    for (const place of this.table.order.keys()) this.reveal(place, 'all');
    if (this.table.finished.has(this.me)) return;
    this.table.finished.add(this.me);
    this.tell();
  }

  get verified() {
    return this.table.finished.size === this.players && this.table.order.every((_, place) => this.sees(this.me, place));
  }

  get awaited() {
    return [...Array(this.players).keys()].filter((player) => player !== this.me && !this.table.finished.has(player));
  }

  announce(data) {
    this.table.said[this.me].push(data);
    this.tell();
  }

  saidBy(player) {
    return this.table.said[player];
  }

  tell() {
    for (const deck of this.table.decks) deck.onChange();
  }
}
