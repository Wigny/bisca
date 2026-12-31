import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_MESSAGE_LENGTH, readText } from '../src/online/chat.js';

test('reads a message in one line, no longer than it could be written', () => {
  assert.equal(readText(' one\n\n two '), 'one two');
  assert.equal(readText('b'.repeat(1000)).length, MAX_MESSAGE_LENGTH);
});

test('refuses a message that says nothing', () => {
  for (const sent of ['', ' \n ']) assert.throws(() => readText(sent), /not a message/);
});
