const test = require('node:test');
const assert = require('node:assert/strict');

const { buildNotesEmbed } = require('./notesEmbed');

test('buildNotesEmbed groups notes by subject', () => {
  const embed = buildNotesEmbed([
    { subject: 'Mathématiques', assessment: 'DS 1', grade: 15, max_grade: 20 },
    { subject: 'Informatique', assessment: 'TP 1', grade: 18, max_grade: 20 },
    { subject: 'Mathématiques', assessment: 'DS 2', grade: 12, max_grade: 20 },
  ]).toJSON();

  assert.deepEqual(embed.fields.map((field) => field.name), ['Mathématiques', 'Informatique']);
  assert.match(embed.fields[0].value, /DS 1/);
  assert.match(embed.fields[0].value, /DS 2/);
  assert.match(embed.fields[1].value, /TP 1/);
});

test('buildNotesEmbed reports when no grades are available', () => {
  const embed = buildNotesEmbed([]).toJSON();

  assert.equal(embed.description, 'Aucune note disponible pour le moment.');
  assert.equal(embed.fields, undefined);
});

test('buildNotesEmbed stays within Discord embed limits', () => {
  const notes = Array.from({ length: 60 }, (_, index) => ({
    subject: `Matière ${index}`,
    assessment: `Évaluation ${index}`,
    grade: 15,
    max_grade: 20,
  }));
  const embed = buildNotesEmbed(notes).toJSON();
  const textLength = (embed.title || '').length +
    (embed.description || '').length +
    (embed.footer?.text || '').length +
    embed.fields.reduce((total, field) => total + field.name.length + field.value.length, 0);

  assert.ok(embed.fields.length <= 25);
  assert.ok(embed.fields.every((field) => field.value.length <= 1024));
  assert.ok(textLength <= 6000);
});
