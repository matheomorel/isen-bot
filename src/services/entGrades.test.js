const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEntGradeRowsFromHtml } = require('./entGrades');

test('parseEntGradeRowsFromHtml extracts ENT grade information', () => {
  const html = `
    <table>
      <tr>
        <th>Matière</th><th>Épreuve</th><th>Libellé</th>
        <th>Date</th><th>Note</th><th>Moyenne de classe</th><th>Min</th><th>Max</th>
      </tr>
      <tr>
        <td>Mathématiques</td><td>Contrôle continu</td><td>DS Algèbre</td>
        <td>15/11/2026</td><td>14,5 / 20</td><td>11,2 / 20</td><td>3,7</td><td>15,6</td>
      </tr>
    </table>
  `;

  assert.deepEqual(parseEntGradeRowsFromHtml(html), [{
    subject: 'Mathématiques',
    assessment: 'DS Algèbre',
    grade: 14.5,
    max_grade: 20,
    class_average: 11.2,
    class_min: 3.7,
    class_max: 15.6,
    date: '15/11/2026',
    code: 'Mathématiques:DS Algèbre:15/11/2026',
  }]);
});

test('parseEntGradeRowsFromHtml reads the real Mes notes (classe) table', () => {
  const html = `
    <table role="grid">
      <thead><tr role="row">
        <th><span>Épreuve</span></th><th><span>Libellé</span></th><th><span>Note</span></th>
        <th><span>Classe</span></th><th><span>Min</span></th><th><span>Max</span></th>
        <th><span>Présents</span></th><th><span>Date</span></th>
      </tr></thead>
      <tbody>
        <tr><td><span>26_CYBER_MED_CYBER1_S1_SCIENCES_MATHS</span></td><td><span>Evaluation mathématiques S1 Bachelor Cyber (EXAM et CC)</span></td><td><span>9,4</span></td><td><span>11,57</span></td><td><span>3,7</span></td><td><span>15,6</span></td><td><span>31</span></td><td><span>03/11/2026</span></td></tr>
      </tbody>
    </table>
  `;

  assert.deepEqual(parseEntGradeRowsFromHtml(html), [{
    subject: 'Mathématiques',
    assessment: 'Evaluation mathématiques S1 Bachelor Cyber (EXAM et CC)',
    grade: 9.4,
    max_grade: 20,
    class_average: 11.57,
    class_min: 3.7,
    class_max: 15.6,
    date: '03/11/2026',
    code: '26_CYBER_MED_CYBER1_S1_SCIENCES_MATHS:Evaluation mathématiques S1 Bachelor Cyber (EXAM et CC):03/11/2026',
  }]);
});
