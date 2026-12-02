const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');

const database = require('../services/database');
const entGrades = require('../services/entGrades');
const moodleGrades = require('../services/moodleGrades');

test('/notes privately navigates from home to module, subject, and back', async () => {
  const originalGetCredentials = database.getCredentials;
  const originalUpdateStudentState = database.updateStudentState;
  const originalFetchEntGradeData = entGrades.fetchEntGradeData;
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
  entGrades.fetchEntGradeData = async (value) => {
    calls.push(['fetchEntGradeData', value]);
    return {
      grades: [{
        subject: 'Algèbre',
        assessment: 'QCM',
        grade: 15,
        max_grade: 20,
        class_average: 11.79,
        code: 'Algèbre:QCM',
      }],
      averages: [{
        subject: 'Algèbre',
        category: 'classe',
        label: 'Moyenne de classe',
        grade: 11.79,
        max_grade: 20,
      }],
    };
  };
  const { data, execute, handleSubjectSelection } = require('../commands/notes');

  const interaction = {
    user: { id: discordId },
    options: { getString: () => 'ent' },
    reply: async (payload) => calls.push(['reply', payload]),
    deferReply: async (...args) => calls.push(['deferReply', ...args]),
    editReply: async (payload) => calls.push(['editReply', payload]),
  };

  try {
    assert.equal(data.name, 'notes');
    assert.deepEqual(data.toJSON().options[0].choices.map((choice) => choice.value), ['ent', 'educisen']);
    await execute(interaction);

    assert.deepEqual(calls[0], ['getCredentials', discordId]);
    assert.deepEqual(calls[1], [
      'deferReply',
      { flags: MessageFlags.Ephemeral },
    ]);
    assert.deepEqual(calls[2], ['fetchEntGradeData', credentials]);
    assert.equal(calls[3][0], 'updateStudentState');
    assert.equal(calls[4][0], 'editReply');
    assert.equal(calls[4][1].components.length, 1);
    assert.match(calls[4][1].components[0].components[0].data.custom_id, /^notes-module:/);
    assert.match(calls[4][1].embeds[0].data.description, /Sélectionne un module/);
    assert.equal(calls[4][1].embeds[0].data.fields[0].name, 'Moyenne générale');

    const customId = calls[4][1].components[0].components[0].data.custom_id;
    const moduleInteractionCalls = [];
    const moduleSelection = {
      customId,
      user: { id: discordId },
      values: ['0'],
      deferUpdate: async () => moduleInteractionCalls.push('acknowledged'),
      editReply: async (payload) => {
        moduleInteractionCalls.push('updated');
        calls.push(['update', payload]);
      },
      followUp: async (payload) => calls.push(['followUp', payload]),
    };
    await require('../commands/notes').handleModuleSelection(moduleSelection);
    assert.deepEqual(moduleInteractionCalls, ['acknowledged', 'updated']);

    const moduleUpdate = calls[5];
    assert.equal(moduleUpdate[0], 'update');
    assert.equal(moduleUpdate[1].components.length, 2);
    assert.match(moduleUpdate[1].embeds[0].data.title, /Notes de l.ENT/);
    assert.match(moduleUpdate[1].components[1].components[0].data.custom_id, /^notes-back-home:/);

    const subjectMenu = moduleUpdate[1].components[0].components[0];
    const subjectInteractionCalls = [];
    await handleSubjectSelection({
      customId: subjectMenu.data.custom_id,
      user: { id: discordId },
      values: ['Algèbre'],
      deferUpdate: async () => subjectInteractionCalls.push('acknowledged'),
      editReply: async (payload) => {
        subjectInteractionCalls.push('updated');
        calls.push(['update-subject', payload]);
      },
      followUp: async (payload) => calls.push(['followUp', payload]),
    });
    assert.deepEqual(subjectInteractionCalls, ['acknowledged', 'updated']);

    const subjectUpdate = calls[6];
    assert.equal(subjectUpdate[0], 'update-subject');
    assert.equal(subjectUpdate[1].components.length, 1);
    const backToModuleId = subjectUpdate[1].components[0].components[0].data.custom_id;
    assert.match(backToModuleId, /^notes-back-module:/);
    assert.match(subjectUpdate[1].embeds[0].data.fields[0].value, /QCM/);
    assert.match(subjectUpdate[1].embeds[0].data.fields[1].value, /Moyenne de classe.*11,79 \/ 20/);

    await require('../commands/notes').handleBackButton({
      customId: backToModuleId,
      user: { id: discordId },
      deferUpdate: async () => {},
      editReply: async (payload) => calls.push(['back-to-module', payload]),
      followUp: async (payload) => calls.push(['followUp', payload]),
    });
    const moduleBack = calls[7];
    assert.equal(moduleBack[0], 'back-to-module');
    assert.equal(moduleBack[1].components.length, 2);
    assert.match(moduleBack[1].embeds[0].data.title, /Notes de l.ENT/);

    const homeBackId = moduleBack[1].components[1].components[0].data.custom_id;
    await require('../commands/notes').handleBackButton({
      customId: homeBackId,
      user: { id: discordId },
      deferUpdate: async () => {},
      editReply: async (payload) => calls.push(['back-home', payload]),
      followUp: async (payload) => calls.push(['followUp', payload]),
    });
    const homeBack = calls[8];
    assert.equal(homeBack[0], 'back-home');
    assert.equal(homeBack[1].components.length, 1);
    assert.match(homeBack[1].embeds[0].data.title, /Tes notes/);
  } finally {
    database.getCredentials = originalGetCredentials;
    database.updateStudentState = originalUpdateStudentState;
    entGrades.fetchEntGradeData = originalFetchEntGradeData;
  }
});

test('/notes loads Educ’ISEN without changing the saved ENT grade state', async () => {
  const originalGetCredentials = database.getCredentials;
  const originalUpdateStudentState = database.updateStudentState;
  const originalFetchMoodleGrades = moodleGrades.fetchMoodleGrades;
  const calls = [];
  const credentials = {
    discord_id: 'discord-user-id',
    isen_username: 'student.name',
    isen_password_encrypted: 'encrypted-password',
  };
  database.getCredentials = () => credentials;
  database.updateStudentState = (...args) => calls.push(['updateStudentState', ...args]);
  moodleGrades.fetchMoodleGrades = async (value) => {
    calls.push(['fetchMoodleGrades', value]);
    return [{
      subject: 'Linux',
      assessment: 'TP 1',
      grade: 15,
      max_grade: 20,
      code: 'Linux:TP 1',
    }];
  };

  try {
    await require('../commands/notes').execute({
      user: { id: credentials.discord_id },
      options: { getString: () => 'educisen' },
      deferReply: async () => {},
      editReply: async (payload) => calls.push(['editReply', payload]),
    });

    assert.equal(calls[0][0], 'fetchMoodleGrades');
    assert.equal(calls[1][0], 'editReply');
    assert.match(calls[1][1].embeds[0].data.title, /Educ’ISEN/);
    assert.deepEqual(
      calls[1][1].components[0].toJSON().components[0].options.map((option) => option.label),
      ['Sciences', 'Langage de programmation', 'Cybersécurité opérationnelle',
        "Informatique et système d'exploitation", 'Réseaux et systèmes informatiques',
        'Sciences humaines et sociales', 'Projet', 'Anglais']
    );
    assert.equal(calls.some(([name]) => name === 'updateStudentState'), false);
  } finally {
    database.getCredentials = originalGetCredentials;
    database.updateStudentState = originalUpdateStudentState;
    moodleGrades.fetchMoodleGrades = originalFetchMoodleGrades;
  }
});
