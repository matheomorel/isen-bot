const test = require('node:test');
const assert = require('node:assert/strict');
const event = require('../events/messageCreate');

test('!confettis is available to any user, reacts to ten latest messages, and privately sends a confetti', async () => {
  const reactions = [];
  const directMessages = [];
  const previousMessages = Array.from({ length: 12 }, (_, index) => ({
    id: `message-${index}`,
    createdTimestamp: index + 1,
    react: async (emoji) => reactions.push([`message-${index}`, emoji]),
  }));
  const commandMessage = {
    id: 'command',
    content: '!confettis',
    author: {
      id: 'any-user-id',
      bot: false,
      send: async (emoji) => directMessages.push(emoji),
    },
    guild: {},
    channel: {
      messages: {
        fetch: async (options) => {
          assert.deepEqual(options, { limit: 11 });
          return new Map([
            ['command', { id: 'command', createdTimestamp: 20 }],
            ...previousMessages.map((message) => [message.id, message]),
          ]);
        },
      },
    },
  };

  await event.execute(commandMessage);

  assert.equal(reactions.length, 10);
  assert.deepEqual(reactions.map(([id]) => id), [
    'message-11',
    'message-10',
    'message-9',
    'message-8',
    'message-7',
    'message-6',
    'message-5',
    'message-4',
    'message-3',
    'message-2',
  ]);
  assert.ok(reactions.every(([, emoji]) => emoji === '🎉'));
  assert.deepEqual(directMessages, ['🎉']);
});

test('!confettis ignores bot messages and messages that do not match the command', async () => {
  let fetched = false;
  let directMessageSent = false;
  await event.execute({
    content: '!confettis',
    author: {
      id: 'any-user-id',
      bot: true,
      send: async () => { directMessageSent = true; },
    },
    guild: {},
    channel: {
      messages: {
        fetch: async () => { fetched = true; return new Map(); },
      },
    },
  });

  assert.equal(fetched, false);
  assert.equal(directMessageSent, false);
});
