const test = require('node:test');
const assert = require('node:assert/strict');
const database = require('../services/database');
const entGrades = require('../services/entGrades');
const moodleGrades = require('../services/moodleGrades');
const command = require('../commands/classement-notes');

test('/classement-notes allows the configured role, even without administrator permission', async () => {
  const originalGetAllCredentials = database.getAllCredentials;
  const originalFetchEntGrades = entGrades.fetchEntGrades;
  const credentials = [
    { discord_id: 'student-a', isen_username: 'alex.martin', isen_password_encrypted: 'encrypted-a' },
    { discord_id: 'student-b', isen_username: 'camille.durand', isen_password_encrypted: 'encrypted-b' },
  ];
  const calls = [];

  database.getAllCredentials = () => credentials;
  entGrades.fetchEntGrades = async (student) => student.discord_id === 'student-a'
    ? [{ assessment: 'Examen', grade: 15, max_grade: 20 }]
    : [{ assessment: 'Examen', grade: 8, max_grade: 10 }];

  const interaction = {
    user: { id: 'admin-id' },
    member: { roles: { cache: { has: (id) => id === '1576945426278654083' } } },
    memberPermissions: { has: () => false },
    inGuild: () => true,
    deferReply: async (payload) => calls.push(['deferReply', payload]),
    editReply: async (payload) => calls.push(['editReply', payload]),
  };

  try {
    assert.equal(command.data.toJSON().default_member_permissions, undefined);
    await command.execute(interaction);

    assert.equal(calls[0][0], 'deferReply');
    assert.equal(calls[1][0], 'editReply');
    assert.equal(calls[1][1].embeds[0].title, 'Classement ENT — Moyenne générale');
    assert.match(calls[1][1].embeds[0].description, /Alex Martin/);
    assert.match(calls[1][1].embeds[0].description, /Camille Durand/);
    assert.ok(calls[1][1].components.length >= 1);
  } finally {
    database.getAllCredentials = originalGetAllCredentials;
    entGrades.fetchEntGrades = originalFetchEntGrades;
  }
});

test('/classement-notes can rank Educ’ISEN grades', async () => {
  const originalGetAllCredentials = database.getAllCredentials;
  const originalFetchMoodleGrades = moodleGrades.fetchMoodleGrades;
  database.getAllCredentials = () => [{
    discord_id: 'student-a',
    isen_username: 'alex.martin',
    isen_password_encrypted: 'encrypted-a',
  }];
  moodleGrades.fetchMoodleGrades = async () => [
    { assessment: 'QCM 1', grade: 15, max_grade: 20 },
  ];
  const calls = [];

  try {
    assert.deepEqual(
      command.data.toJSON().options[0].choices.map((choice) => choice.value),
      ['ent', 'educisen']
    );
    await command.execute({
      user: { id: 'authorized-user' },
      member: { roles: { cache: { has: (id) => id === '1576945426278654083' } } },
      inGuild: () => true,
      options: { getString: () => 'educisen' },
      deferReply: async (payload) => calls.push(['deferReply', payload]),
      editReply: async (payload) => calls.push(['editReply', payload]),
    });

    assert.equal(calls[1][1].embeds[0].title, 'Classement Educ’ISEN — Moyenne générale');
    assert.match(calls[1][1].embeds[0].description, /Alex Martin/);
  } finally {
    database.getAllCredentials = originalGetAllCredentials;
    moodleGrades.fetchMoodleGrades = originalFetchMoodleGrades;
  }
});

test('/classement-notes rejects administrators who do not have the configured role', async () => {
  const originalGetAllCredentials = database.getAllCredentials;
  let credentialsRead = false;
  database.getAllCredentials = () => {
    credentialsRead = true;
    return [];
  };
  const replies = [];

  try {
    await command.execute({
      user: { id: 'not-admin' },
      member: { roles: { cache: { has: () => false } } },
      memberPermissions: { has: () => true },
      reply: async (payload) => replies.push(payload),
    });

    assert.equal(credentialsRead, false);
    assert.match(replies[0].content, /réservée aux membres du rôle autorisé/);
  } finally {
    database.getAllCredentials = originalGetAllCredentials;
  }
});
