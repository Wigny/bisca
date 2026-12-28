import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Post } from '../src/online/post.js';
import { quickCard } from '../src/game/bot.js';
import { start, terms } from './dealing.js';
import { SharedDeal } from '../src/online/deal.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('four people play a whole deal over a network where what is sent takes more or less to be, and comes out of order', async () => {
  const shared = terms(4);
  const posts = new Map();
  const deals = start(shared).map(({ seat }) => new SharedDeal(shared, seat, () => posts.get(shared.ids[seat])?.tell()));
  for (const [seat, id] of shared.ids.entries()) {
    // Any message can take several times longer than the next, and come after it.
    const send = async (to, text) => {
      await wait(Math.random() * 8);
      posts.get(to).receive(id, JSON.parse(text));
      posts.get(to).tell();
    };
    posts.set(id, new Post([deals[seat]], send));
  }
  for (const post of posts.values()) post.tell();
  deals[1].chooseTrump(false);
  const canPlay = () => deals.find((deal) => deal.view?.turn === deal.seat && deal.view.playable.length > 0);
  for (let i = 0; !deals.every((deal) => deal.over); i++) {
    assert.ok(i < 5000 && !deals.some((deal) => deal.spoiled), 'it stopped');
    const deal = canPlay();
    if (deal?.view.canExchange) deal.exchange();
    else deal?.play(quickCard(deal.view));
    await wait(1);
  }
});
