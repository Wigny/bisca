import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_MESSAGE_LENGTH, readMessage } from '../src/online/chat.js';
import { MAX_NAME_LENGTH } from '../src/online/session.js';

const read = (message) => readMessage(JSON.stringify(message));

test('reads a message in one line, no longer than it could be written', () => {
  assert.deepEqual(read({ name: ' Ana ', text: 'one\n\n two ', more: 1 }), { name: 'Ana', text: 'one two' });
  const { name, text } = read({ name: 'a'.repeat(1000), text: 'b'.repeat(1000) });
  assert.deepEqual([name.length, text.length], [MAX_NAME_LENGTH, MAX_MESSAGE_LENGTH]);
});

test('refuses what is not a message', () => {
  for (const sent of ['', 'null', '[]', '{}']) assert.throws(() => readMessage(sent), sent);
  for (const message of [{ name: 'Ana', text: ' ' }, { name: '', text: 'hi' }, { name: 'Ana', text: { a: 1 } }]) {
    assert.throws(() => read(message), JSON.stringify(message));
  }
});
