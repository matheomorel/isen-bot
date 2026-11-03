const test = require('node:test');
const assert = require('node:assert/strict');

const database = require('../services/database');
const moodleGrades = require('../services/moodleGrades');

test('/notes sends the saved user grades visibly in the invoking channel', async () => {
  const originalGetCredentials = database.getCredentials;
  const originalUpdateStudentState = database.updateStudentState;
  const originalFetchMoodleGrades = moodleGrades.fetchMoodleGrades;
  const discordId = 'discord-user-id';
  const credentials = {
    discord_id: discordId,
    isen_username: 'student.name',
    isen_password_encrypted: 'encrypted-password',
  };
  const calls = [];

  database.getCredentials = (id) => {
    calls.push(['getCredentials', id]);
    return credentials;
  };
  database.updateStudentState = (id, state) => calls.push(['updateStudentState', id, state]);
  moodleGrades.fetchMoodleGrades = async (value) => {
    calls.push(['fetchMoodleGrades', value]);
    return [{
      subject: 'anglais',
      assessment: 'Test',
      grade: 15,
      max_grade: 20,
      code: 'anglais:Test',
    }];
  };
  const { data, execute } = require('../commands/notes');

  const interaction = {
    user: { id: discordId },
    reply: async (payload) => calls.push(['reply', payload]),
    deferReply: async (...args) => calls.push(['deferReply', ...args]),
    editReply: async (payload) => calls.push(['editReply', payload]),
  };

  try {
    assert.equal(data.name, 'notes');
    await execute(interaction);

    assert.deepEqual(calls[0], ['getCredentials', discordId]);
    assert.deepEqual(calls[1], ['deferReply']);
    assert.deepEqual(calls[2], ['fetchMoodleGrades', credentials]);
    assert.equal(calls[3][0], 'updateStudentState');
    assert.equal(calls[3][1], discordId);
    assert.equal(calls[4][0], 'editReply');
    assert.equal(calls[4][1].embeds.length, 1);
    assert.equal(calls[4][1].flags, undefined);
  } finally {
    database.getCredentials = originalGetCredentials;
    database.updateStudentState = originalUpdateStudentState;
    moodleGrades.fetchMoodleGrades = originalFetchMoodleGrades;
  }
});
