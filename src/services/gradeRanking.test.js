const test = require('node:test');
const assert = require('node:assert/strict');
const {
  formatIsenName,
  getAssessmentOptions,
  getGradeRanking,
} = require('./gradeRanking');

test('grade ranking orders normalized general averages and specific assessments', () => {
  const students = [
    {
      displayName: 'Alex Martin',
      grades: [
        { assessment: 'Examen', grade: 15, max_grade: 20 },
        { assessment: 'QCM', grade: 9, max_grade: 10 },
      ],
    },
    {
      displayName: 'Camille Durand',
      grades: [
        { assessment: 'Examen', grade: 8, max_grade: 10 },
        { assessment: 'QCM', grade: 14, max_grade: 20 },
      ],
    },
  ];

  assert.deepEqual(getGradeRanking(students).map((student) => student.displayName), [
    'Alex Martin',
    'Camille Durand',
  ]);
  assert.deepEqual(getGradeRanking(students, 'Examen').map((student) => student.displayName), [
    'Camille Durand',
    'Alex Martin',
  ]);
  assert.equal(getGradeRanking(students, 'Examen')[0].gradeText, '8 / 10');
});

test('assessment options count grades and registered ENT usernames become readable names', () => {
  const students = [{
    displayName: 'Alex Martin',
    grades: [
      { assessment: 'QCM' },
      { assessment: 'QCM' },
      { assessment: 'Examen' },
    ],
  }];

  assert.deepEqual(getAssessmentOptions(students), [
    { assessment: 'Examen', count: 1 },
    { assessment: 'QCM', count: 2 },
  ]);
  assert.equal(formatIsenName('matheo.morel'), 'Matheo Morel');
  assert.equal(formatIsenName('lea-marie.doe-smith'), 'Lea-Marie Doe-Smith');
});
