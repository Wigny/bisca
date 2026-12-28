// Deals between people, each with their copy, for the tests. Not a test file itself.
import assert from 'node:assert/strict';
import { quickCard } from '../src/game/bot.js';
import { SharedDeal } from '../src/online/deal.js';

export const copy = (value) => JSON.parse(JSON.stringify(value));

/**
 * Passes on, as JSON, all that each SharedDeal has for the others, until nobody has more to do.
 * alter: changes the messages of a deck on their way, as a cheater could.
 */
export const talk = async (deals, alter = () => {}) => {
  for (let i = 0; ; i++) {
    assert.ok(i < 200, 'they never stop talking');
    await Promise.all(deals.map((deal) => deal.idle()));
    const sent = deals.flatMap((deal) => deal.waiting.map((to) => ({ from: deal.seat, to, parcels: copy(deal.parcelsFor(to)) })));
    if (sent.length === 0) return;
    for (const { from, to, parcels } of sent) for (const { data } of parcels) alter(data.messages, from, to);
    for (const { from, to, parcels } of sent) for (const parcel of parcels) deals.find(({ seat }) => seat === to).receive(from, parcel);
  }
};

export const nobody = () => {};
export const seats = (players) => [...Array(players).keys()];
let ids = 0;
export const terms = (players, more = {}) => ({ id: `deal${ids++}`, ids: ['ana', 'bob', 'cris', 'dani'].slice(0, players), dealer: 0, before: [0, 0], ...more });
export const start = (shared) => seats(shared.ids.length).map((seat) => new SharedDeal(shared, seat, nobody));
export const dealt = async (players, knock = false, more) => {
  const deals = start(terms(players, more));
  if (players === 4) deals.find((deal) => deal.chooser === deal.seat).chooseTrump(knock);
  await talk(deals);
  return deals;
};
/** Whoever's turn it is plays, exchanging first if they can. */
export const move = (deals) => {
  const deal = deals[deals[0].game.turn];
  if (deal.view.canExchange) deal.exchange();
  deal.play(quickCard(deal.view));
  return deal;
};
export const spoiled = (deals) => deals.map((deal) => deal.spoiled);
