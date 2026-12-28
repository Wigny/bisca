import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inOrder } from '../src/order.js';
import { Post } from '../src/post.js';
import { quickCard } from '../src/bot.js';
import { start, terms } from './dealing.js';
import { SharedDeal } from '../src/deal.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('sends each thing once the one before is sent, or lost, and to each person apart', async () => {
  const sent = [];
  const { send, forget } = inOrder(async (to, text) => {
    if (text === 'large') await wait(20);
    if (text === 'stuck') await new Promise(() => {});
    if (text === 'lost') throw new Error('they left');
    sent.push(`${to} ${text}`);
  });
  for (const text of ['large', 'lost', 'small']) send('ana', text);
  send('bob', 'small');
  await wait(60);
  assert.deepEqual(sent, ['bob small', 'ana large', 'ana small']);
  send('ana', 'stuck');
  send('ana', 'never');
  forget('ana');
  send('ana', 'back');
  await wait(20);
  assert.deepEqual(sent.slice(3), ['ana back']);
});

test('four people play a whole deal over a network where what is sent takes more or less to be', async () => {
  const shared = terms(4);
  const posts = new Map();
  const deals = start(shared).map(({ seat }) => new SharedDeal(shared, seat, () => posts.get(shared.ids[seat])?.tell()));
  for (const [seat, id] of shared.ids.entries()) {
    // Any message can take several times longer than the next.
    const { send } = inOrder(async (to, text) => {
      await wait(Math.random() * 8);
      posts.get(to).receive(id, JSON.parse(text));
      posts.get(to).tell();
    });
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
