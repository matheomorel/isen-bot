const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');

const { encrypt } = require('../utils/encryption');
const {
  moodleGradeReports,
  moodleLoginUrl,
  moodleLogoutUrl,
  moodleModules,
} = require('../config');
const {
  buildMoodleLogoutUrl,
  getMoodleSesskey,
  mergeCookies,
  parseGradeRowsFromHtml,
} = require('./moodleBrowser');
const { fetchMoodleGrades } = require('./moodleGrades');

test('parseGradeRowsFromHtml extracts real Moodle grade rows and ignores summary rows', () => {
  const html = `
    <table>
      <tr><th>Élément d’évaluation</th><th>Note</th><th>Valeurs possibles</th></tr>
      <tr><td>Devoir Installation pratique de Debian GNU/Linux</td><td>0,00 % (vide)</td><td>0–20</td></tr>
      <tr><td>Test QCM #1 Archi OS Cyber1</td><td>7,23 Actions Analyse de l’évaluation</td><td>0–20</td></tr>
      <tr><td>Moyenne des notes</td><td>7,23</td><td>0–20</td></tr>
    </table>
  `;

  const result = parseGradeRowsFromHtml(html, 'S01 Architecture OS B1 Cyber');
  assert.equal(result.length, 2);
  assert.equal(result[0].assessment, 'Installation pratique de Debian GNU/Linux');
  assert.equal(result[1].assessment, 'QCM #1 Archi OS Cyber1');
  assert.equal(result[1].grade, 7.23);
  assert.equal(result[1].max_grade, 20);
  assert.equal(result[0].grade, 0);
});

test('parseGradeRowsFromHtml reads grades, not Moodle weight or percentage columns', () => {
  const html = `
    <table>
      <tr>
        <th class="column-itemname">Élément d’évaluation</th>
        <th class="column-weight">Pondération calculée</th>
        <th class="column-grade">Note</th>
        <th class="column-range">Valeurs possibles</th>
        <th class="column-percentage">Pourcentage</th>
      </tr>
      <tr>
        <th class="column-itemname">Devoir Installation pratique de Debian GNU/Linux</th>
        <td class="column-weight">6,00 %</td>
        <td class="column-grade">3,50</td>
        <td class="column-range">0-5</td>
        <td class="column-percentage">70,00 %</td>
      </tr>
      <tr>
        <th class="column-itemname">Devoir TP : Mémoire Virtuelle, MMU et Protection</th>
        <td class="column-weight">20,00 %</td>
        <td class="column-grade">12,00</td>
        <td class="column-range">0–20</td>
        <td class="column-percentage">60,00 %</td>
      </tr>
      <tr>
        <th class="column-itemname">Test QCM #1 Archi OS Cyber1</th>
        <td class="column-weight">40,00 %</td>
        <td class="column-grade">8,25 Actions Analyse de l’évaluation</td>
        <td class="column-range">0–20</td>
        <td class="column-percentage">41,25 %</td>
      </tr>
      <tr>
        <th class="column-itemname">Test QCM Examen Archi. OS</th>
        <td class="column-weight">100,00 %</td>
        <td class="column-grade">16,00 Actions Analyse de l’évaluation</td>
        <td class="column-range">0–20</td>
        <td class="column-percentage">80,00 %</td>
      </tr>
      <tr>
        <th class="column-itemname">Devoir TP : Frontière Noyau &amp; Appels Système</th>
        <td class="column-weight">23,00 %</td>
        <td class="column-grade">9,00</td>
        <td class="column-range">0–20</td>
        <td class="column-percentage">45,00 %</td>
      </tr>
    </table>
  `;

  const grades = parseGradeRowsFromHtml(html, 'Architecture des OS Level 1');
  assert.deepEqual(
    grades.map(({ assessment, grade, max_grade }) => ({ assessment, grade, max_grade })),
    [
      { assessment: 'Installation pratique de Debian GNU/Linux', grade: 3.5, max_grade: 5 },
      { assessment: 'TP : Mémoire Virtuelle, MMU et Protection', grade: 12, max_grade: 20 },
      { assessment: 'QCM #1 Archi OS Cyber1', grade: 8.25, max_grade: 20 },
      { assessment: 'QCM Examen Archi. OS', grade: 16, max_grade: 20 },
      { assessment: 'TP : Frontière Noyau & Appels Système', grade: 9, max_grade: 20 },
    ]
  );
});

test('getMoodleSesskey extracts the session key from Moodle page markup', () => {
  assert.equal(
    getMoodleSesskey('<a href="/cours/login/logout.php?sesskey=dynamic-key">Déconnexion</a>'),
    'dynamic-key'
  );
  assert.equal(
    getMoodleSesskey('<script>M.cfg = {"sesskey":"script-key"};</script>'),
    'script-key'
  );
  assert.equal(
    getMoodleSesskey('<input type="hidden" name="sesskey" value="form-key">'),
    'form-key'
  );
});

test('buildMoodleLogoutUrl adds the current Moodle session key', () => {
  const url = new URL(buildMoodleLogoutUrl('dynamic/key'));

  assert.equal(url.origin, 'https://educ.isen-mediterranee.fr');
  assert.equal(url.pathname, '/cours/login/logout.php');
  assert.equal(url.searchParams.get('sesskey'), 'dynamic/key');
});

test('mergeCookies replaces an old Moodle session cookie', () => {
  assert.equal(
    mergeCookies('MoodleSession=before; MoodleID=student', ['MoodleSession=after; Path=/']),
    'MoodleSession=after; MoodleID=student'
  );
});

test('Moodle configuration retains all original modules and excludes empty grade URLs', () => {
  assert.equal(moodleModules.length, 8);
  assert.equal(moodleModules.reduce((count, module) => count + module.subjects.length, 0), 14);
  assert.equal(moodleGradeReports.length, 12);
  assert.ok(moodleGradeReports.every((report) => report.url && report.module));
});

test('fetchMoodleGrades visits configured subjects and logs out with page sesskey', async () => {
  const originalGet = axios.get;
  const originalPost = axios.post;
  const requests = [];
  const expectedPassword = 'test-password';

  axios.get = async (url, options) => {
    requests.push({ method: 'GET', url, options });
    if (url === moodleLoginUrl) {
      return {
        data: '<input name="logintoken" value="login-token">',
        headers: { 'set-cookie': ['MoodleSession=login; Path=/'] },
      };
    }
    const report = moodleGradeReports.find((item) => item.url === url);
    if (report) {
      return {
        data: `<title>Grades | ${report.subject}</title><a href="?sesskey=current-session-key">Logout</a><table><tr><td>Test ${report.subject}</td><td>15,00</td><td>0–20</td></tr></table>`,
        headers: { 'set-cookie': [] },
      };
    }
    if (url === buildMoodleLogoutUrl('current-session-key')) {
      return { data: '', headers: {} };
    }
    throw new Error(`Unexpected Moodle URL: ${url}`);
  };
  axios.post = async (url, body, options) => {
    requests.push({ method: 'POST', url, body, options });
    return {
      data: '<input name="logintoken" value="page-token">',
      status: 303,
      headers: {
        location: '/cours/login/index.php?testsession=1',
        'set-cookie': ['MoodleSession=authenticated; Path=/'],
      },
    };
  };

  try {
    const grades = await fetchMoodleGrades({
      isen_username: 'student.name',
      isen_password_encrypted: encrypt(expectedPassword),
    });

    assert.deepEqual(grades.map((grade) => grade.subject), moodleGradeReports.map((report) => report.subject));
    assert.equal(grades[0].module, moodleGradeReports[0].module);
    assert.equal(grades[0].coefficient, moodleGradeReports[0].coefficient);
    assert.equal(requests[0].url, moodleLoginUrl);
    assert.equal(requests[1].url, moodleLoginUrl);
    const form = new URLSearchParams(requests[1].body);
    assert.equal(form.get('username'), 'student.name');
    assert.equal(form.get('password'), expectedPassword);
    assert.deepEqual(
      requests.slice(2, 2 + moodleGradeReports.length).map((request) => request.url),
      moodleGradeReports.map((report) => report.url)
    );
    assert.match(requests[2].options.headers.Cookie, /MoodleSession=authenticated/);
    assert.doesNotMatch(requests[2].options.headers.Cookie, /MoodleSession=login/);
    const logoutRequestIndex = 2 + moodleGradeReports.length;
    assert.equal(new URL(requests[logoutRequestIndex].url).searchParams.get('sesskey'), 'current-session-key');
    assert.equal(requests.filter((request) => request.url === buildMoodleLogoutUrl('current-session-key')).length, 1);
    assert.match(requests[logoutRequestIndex].options.headers.Cookie, /MoodleSession=authenticated/);
  } finally {
    axios.get = originalGet;
    axios.post = originalPost;
  }
});

test('fetchMoodleGrades detects rejected credentials when Moodle returns the login page', async () => {
  const originalGet = axios.get;
  const originalPost = axios.post;
  const requests = [];

  axios.get = async (url) => {
    requests.push(url);
    if (url === moodleLoginUrl) {
      return {
        data: '<input name="logintoken" value="login-token">',
        headers: { 'set-cookie': ['MoodleSession=login; Path=/'] },
      };
    }
    if (moodleGradeReports.some((report) => report.url === url)) {
      return {
        data: '<form><input name="logintoken" value="retry-token"></form>',
        headers: { 'set-cookie': [] },
      };
    }
    throw new Error(`Unexpected Moodle URL: ${url}`);
  };
  axios.post = async () => ({
    data: '',
    headers: { 'set-cookie': ['MoodleSession=login-failed; Path=/'] },
  });

  try {
    await assert.rejects(
      fetchMoodleGrades({
        isen_username: 'student.name',
        isen_password_encrypted: encrypt('test-password'),
      }),
      (error) => error.code === 'MOODLE_AUTHENTICATION_FAILED'
    );
    assert.deepEqual(requests, [moodleLoginUrl, moodleGradeReports[0].url]);
  } finally {
    axios.get = originalGet;
    axios.post = originalPost;
  }
});

test('fetchMoodleGrades preserves unexpected grade page errors when sesskey is missing', async () => {
  const originalGet = axios.get;
  const originalPost = axios.post;
  const requests = [];

  axios.get = async (url) => {
    requests.push(url);
    if (url === moodleLoginUrl) {
      return {
        data: '<input name="logintoken" value="login-token">',
        headers: { 'set-cookie': ['MoodleSession=login; Path=/'] },
      };
    }
    if (moodleGradeReports.some((report) => report.url === url)) {
      return { data: '<html>Unexpected grade page</html>', headers: { 'set-cookie': [] } };
    }
    throw new Error(`Unexpected Moodle URL: ${url}`);
  };
  axios.post = async () => ({
    data: '',
    headers: { 'set-cookie': ['MoodleSession=authenticated; Path=/'] },
  });

  try {
    await assert.rejects(
      fetchMoodleGrades({
        isen_username: 'student.name',
        isen_password_encrypted: encrypt('test-password'),
      }),
      (error) => error.code === 'MOODLE_PAGE_FORMAT_UNEXPECTED'
    );
    assert.equal(requests.length, 2);
  } finally {
    axios.get = originalGet;
    axios.post = originalPost;
  }
});
