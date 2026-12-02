const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildModuleNotesEmbed,
  buildNotesHomeEmbed,
  buildNotesEmbed,
  buildNotesBackButton,
  buildNotesModuleMenu,
  buildNotesSubjectMenu,
  buildSubjectNotesEmbed,
} = require('./notesEmbed');

test('buildNotesHomeEmbed displays module averages and the weighted general average', () => {
  const embed = buildNotesHomeEmbed(
    [
      {
        name: 'Sciences',
        subjects: [
          { name: 'Algèbre', coefficient: 2 },
          { name: 'Algorithmie', coefficient: 1 },
        ],
      },
      {
        name: 'Anglais',
        subjects: [{ name: 'anglais', coefficient: 1 }],
      },
      {
        name: 'Projet',
        subjects: [{ name: 'Projet S1', coefficient: null }],
      },
    ],
    [
      { subject: 'Algèbre', module: 'Sciences', label: 'Moyenne de classe', grade: 12, max_grade: 20 },
      { subject: 'Algorithmie', module: 'Sciences', label: 'Moyenne de classe', grade: 15, max_grade: 20 },
      { subject: 'anglais', module: 'Anglais', label: 'Moyenne de classe', grade: 14, max_grade: 20 },
    ]
  ).toJSON();

  assert.match(embed.title, /ENT/);
  assert.equal(embed.fields[0].name, 'Moyenne générale');
  assert.match(embed.fields[0].value, /13,25 \/ 20/);
  assert.equal(embed.fields[1].name, 'Sciences');
  assert.match(embed.fields[1].value, /13 \/ 20/);
  assert.equal(embed.fields[3].name, 'Projet');
  assert.match(embed.fields[3].value, /indisponible/);
});

test('buildNotesHomeEmbed identifies Educ’ISEN as the selected source', () => {
  const embed = buildNotesHomeEmbed(
    [{ name: 'Notes d’Educ’ISEN', subjects: [{ name: 'Linux', coefficient: 1 }] }],
    [],
    [{ subject: 'Linux', assessment: 'TP 1', grade: 15, max_grade: 20 }],
    'Educ’ISEN'
  ).toJSON();

  assert.match(embed.title, /Educ’ISEN/);
  assert.equal(embed.fields[1].name, 'Notes d’Educ’ISEN');
});

test('buildNotesModuleEmbed calculates a weighted module average from configured coefficients', () => {
  const embed = buildModuleNotesEmbed(
    {
      name: 'Sciences',
      subjects: [
        { name: 'Algèbre', coefficient: 2 },
        { name: 'Algorithmie', coefficient: 1 },
        { name: 'Elec', coefficient: null },
      ],
    },
    [
      { subject: 'Algèbre', module: 'Sciences', label: 'Moyenne de classe', grade: 12, max_grade: 20 },
      { subject: 'Algorithmie', module: 'Sciences', label: 'Moyenne de classe', grade: 15, max_grade: 20 },
      { subject: 'Elec', module: 'Sciences', label: 'Moyenne de classe', grade: 18, max_grade: 20 },
    ]
  ).toJSON();

  assert.equal(embed.fields[0].name, 'Moyenne pondérée du module');
  assert.match(embed.fields[0].value, /13 \/ 20/);
  assert.match(embed.fields[0].value, /2 matière\(s\)/);
});

test('buildNotesHomeEmbed estimates a module average from available ENT averages', () => {
  const embed = buildNotesHomeEmbed(
    [{
      name: "Informatique et système d'exploitation",
      subjects: [
        { name: 'Architecture des OS Level 1', coefficient: 0.5 },
        { name: 'Linux', coefficient: 2 },
      ],
    }],
    [
      {
        subject: 'Architecture des OS Level 1',
        module: "Informatique et système d'exploitation",
        label: 'Moyenne de classe',
        grade: 11,
        max_grade: 20,
      },
    ],
    [
      { subject: 'Linux', assessment: 'TP 1', grade: 18, max_grade: 20 },
      { subject: 'Linux', assessment: 'TP 2', grade: 16, max_grade: 20 },
    ]
  ).toJSON();

  assert.match(embed.fields[1].value, /Estimée · 15,8 \/ 20/);
  assert.match(embed.fields[1].value, /2 matière/);
  assert.match(embed.description, /moyennes de classe/);
});

test('buildNotesHomeEmbed falls back to individual grades when a subject has no class average', () => {
  const embed = buildNotesHomeEmbed(
    [{
      name: 'Sciences',
      subjects: [
        { name: 'Algèbre', coefficient: 1 },
        { name: 'Algorithmie', coefficient: 1 },
      ],
    }],
    [],
    [
      { subject: 'Algèbre', assessment: 'DS 1', grade: 14, max_grade: 20 },
      { subject: 'Algèbre', assessment: 'DS 2', grade: 16, max_grade: 20 },
      { subject: 'Algorithmie', assessment: 'TP 1', grade: 10, max_grade: 20 },
    ]
  ).toJSON();

  assert.match(embed.fields[1].value, /Estimée · 12,5 \/ 20/);
  assert.match(embed.fields[1].value, /2 matière/);
});

test('notes navigation has separate module, subject, and return controls', () => {
  const modules = [{ name: 'Sciences', subjects: [{ name: 'Algèbre', coefficient: 2 }] }];
  const moduleMenu = buildNotesModuleMenu(modules, 'user', 'session')[0].toJSON();
  const subjectMenu = buildNotesSubjectMenu(modules[0].subjects, 'user', 'session', 0)[0].toJSON();
  const backButton = buildNotesBackButton('notes-back-home:user:session', 'Retour à l’accueil')[0].toJSON();

  assert.equal(moduleMenu.components[0].custom_id, 'notes-module:user:session');
  assert.equal(moduleMenu.components[0].options[0].label, 'Sciences');
  assert.equal(subjectMenu.components[0].custom_id, 'notes-subject:user:session:0');
  assert.equal(subjectMenu.components[0].options[0].value, 'Algèbre');
  assert.equal(backButton.components[0].custom_id, 'notes-back-home:user:session');
});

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

test('buildSubjectNotesEmbed explains when a configured subject has no grades', () => {
  const embed = buildSubjectNotesEmbed([], 'Langage C').toJSON();

  assert.equal(embed.description, 'Aucune note disponible pour le moment.');
});

test('buildSubjectNotesEmbed shows class min and max separately from the grade scale', () => {
  const embed = buildSubjectNotesEmbed([], 'Mathématiques', [{
    subject: 'Mathématiques',
    assessment: 'DS Algèbre',
    label: 'Moyenne de classe',
    grade: 11.57,
    max_grade: 20,
    class_min: 3.7,
    class_max: 15.6,
  }]).toJSON();

  assert.match(embed.fields[0].value, /Moyenne de classe · DS Algèbre/);
  assert.match(embed.fields[0].value, /11,57 \/ 20/);
  assert.match(embed.fields[0].value, /Min\. 3,7 \/ 20/);
  assert.match(embed.fields[0].value, /Max\. 15,6 \/ 20/);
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
