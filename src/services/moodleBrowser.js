const axios = require('axios');
const {
  moodleLoginUrl,
  moodleGradeReports,
  moodleLogoutUrl,
} = require('../config');
const { decrypt } = require('../utils/encryption');

function stripHtml(value = '') {
  return String(value)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&eacute;/gi, 'é')
    .replace(/&agrave;/gi, 'à')
    .replace(/&ecirc;/gi, 'ê')
    .replace(/&ouml;/gi, 'ö')
    .replace(/&ocirc;/gi, 'ô')
    .replace(/&rsquo;/gi, "'")
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeNumber(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = String(raw).replace(/[^0-9,.-]/g, '').replace(',', '.');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  const numeric = Number(cleaned);
  return Number.isFinite(numeric) ? numeric : null;
}

function parseGradeRowsFromHtml(html, courseName = 'Matière') {
  const rows = [...String(html).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const results = [];

  for (const row of rows) {
    const cells = [...row[1].matchAll(/<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi)]
      .map((match) => ({
        attributes: match[2],
        text: stripHtml(match[3]),
      }));
    const getColumnCell = (columnName) => cells.find((cell) => {
      const classAttribute = cell.attributes.match(/\bclass=["']([^"']*)["']/i)?.[1] || '';
      return classAttribute.split(/\s+/).includes(`column-${columnName}`);
    });
    const itemCell = getColumnCell('itemname');
    const gradeCell = getColumnCell('grade');
    const rangeCell = getColumnCell('range');
    if (!itemCell || !gradeCell || !rangeCell) continue;

    const assessmentCell = itemCell.text;
    if (!/Devoir|Test|QCM|Quiz|Contrôle|Projet|Evaluation|évaluation/i.test(assessmentCell)) continue;
    if (/Moyenne des notes|Tendance centrale|Total de|Total du cours/i.test(assessmentCell)) continue;

    const gradeMatch = gradeCell.text.match(/-?\d+(?:[.,]\d+)?/);
    const rangeMatches = [...rangeCell.text.matchAll(/\d+(?:[.,]\d+)?/g)];
    const gradeValue = normalizeNumber(gradeMatch?.[0]);
    const maxValue = normalizeNumber(rangeMatches[rangeMatches.length - 1]?.[0]);
    if (gradeValue === null || maxValue === null) continue;

    const assessment = assessmentCell
      .replace(/^\s*(?:Devoir|Test|QCM|Quiz|Contrôle|Projet)\s+/i, '')
      .trim() || 'Évaluation';
    results.push({
      subject: courseName,
      assessment,
      grade: gradeValue,
      max_grade: maxValue,
      coefficient: null,
      date: '',
      code: `${courseName}:${assessment}`,
    });
  }

  if (results.length) return results;

  for (const row of rows) {
    const cells = [...row[1].matchAll(/<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi)]
      .map((match) => stripHtml(match[1]));
    if (cells.length < 3) continue;

    const text = cells.join(' | ');
    if (!/Devoir|Test|QCM|Quiz|Contrôle|Projet|Evaluation|évaluation/i.test(text)) continue;
    if (/Moyenne des notes|Tendance centrale|Total de|Total du cours/i.test(text)) continue;

    const assessmentCell = cells.find((cell) => /Devoir|Test|QCM|Quiz|Contrôle|Projet|Evaluation|évaluation/i.test(cell));
    const maxCell = cells.find((cell) => /\d.*[–-].*\d|\d\s*\/\s*\d|\d\s*–\s*\d|\d\s*-\s*\d/i.test(cell));
    const noteCell = cells.find((cell) =>
      /^\s*\d+(?:[.,]\d+)?(?=\s|%|\/|$)/.test(cell) &&
      !/Valeurs possibles|Pondération|Pourcentage/i.test(cell) &&
      cell !== maxCell
    );

    if (!assessmentCell || !noteCell) continue;

    let assessment = stripHtml(assessmentCell)
      .replace(/^\s*(?:Devoir|Test|QCM|Quiz|Contrôle|Projet)\s+/i, '')
      .trim();

    const gradeValue = normalizeNumber((noteCell.match(/\d+[.,]\d+|\d+/) || [])[0]);
    const maxMatches = [...String(maxCell || '').matchAll(/\d+(?:[.,]\d+)?/g)];
    const maxValue = normalizeNumber(maxMatches[maxMatches.length - 1]?.[0]);

    if (!assessment) assessment = 'Évaluation';
    if (gradeValue === null) continue;
    if (maxValue === null) continue;

    results.push({
      subject: courseName,
      assessment,
      grade: gradeValue,
      max_grade: maxValue,
      coefficient: null,
      date: '',
      code: `${courseName}:${assessment}`,
    });
  }

  return results;
}

function getMoodleLoginFormToken(html) {
  const match = String(html).match(/name=["']logintoken["'][^>]*value=["']([^"']+)["']/i);
  return match ? match[1] : '';
}

function mergeCookies(existingCookies, setCookies = []) {
  const cookies = new Map();
  for (const cookie of String(existingCookies || '').split(';')) {
    const pair = cookie.trim();
    const separator = pair.indexOf('=');
    if (separator > 0) cookies.set(pair.slice(0, separator), pair);
  }
  for (const setCookie of setCookies) {
    const pair = String(setCookie).split(';')[0].trim();
    const separator = pair.indexOf('=');
    if (separator > 0) cookies.set(pair.slice(0, separator), pair);
  }
  return [...cookies.values()].join('; ');
}

function isMoodleLoginRedirect(location = '') {
  return /\/login\/index\.php(?:[?#]|$)/i.test(String(location));
}

function createMoodleLoginError() {
  const error = new Error('Moodle rejected the saved username or password');
  error.code = 'MOODLE_AUTHENTICATION_FAILED';
  return error;
}

function getMoodleSesskey(html) {
  const source = String(html).replace(/&amp;/gi, '&');
  const inputTags = source.match(/<input\b[^>]*>/gi) || [];

  for (const tag of inputTags) {
    const name = tag.match(/\bname=["']([^"']+)["']/i)?.[1];
    if (name?.toLowerCase() !== 'sesskey') continue;
    const value = tag.match(/\bvalue=["']([^"']+)["']/i)?.[1];
    if (value) return value;
  }

  const patterns = [
    /[?&]sesskey=([^&"'\s<>]+)/i,
    /(?:["']sesskey["']\s*:|(?:M\.cfg\.)?sesskey\s*=)\s*["']([^"']+)["']/i,
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match) return match[1].replace(/&amp;/gi, '&');
  }

  return '';
}

function buildMoodleLogoutUrl(sesskey) {
  if (!sesskey) throw new Error('Moodle session key unavailable');
  const url = new URL(moodleLogoutUrl);
  url.searchParams.set('sesskey', sesskey);
  return url.toString();
}

async function fetchMoodleGradePages(credentials) {
  if (!moodleGradeReports.length) {
    throw new Error('No Moodle grade report URLs are configured');
  }

  const password = decrypt(credentials.isen_password_encrypted);
  let cookies = '';
  let sesskey = '';
  let loginSubmitted = false;

  try {
    const loginPage = await axios.get(moodleLoginUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      timeout: 20000,
      maxRedirects: 0,
      validateStatus: (status) => status >= 200 && status < 400,
    });

    cookies = mergeCookies(cookies, loginPage.headers['set-cookie']);
    const loginToken = getMoodleLoginFormToken(loginPage.data || '');
    if (!loginToken) {
      throw new Error('Moodle login token unavailable');
    }

    const authResponse = await axios.post(
      moodleLoginUrl,
      new URLSearchParams({
        username: credentials.isen_username,
        password,
        logintoken: loginToken,
      }).toString(),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: cookies,
          'User-Agent': 'Mozilla/5.0',
        },
        timeout: 20000,
        maxRedirects: 0,
        validateStatus: (status) => status >= 200 && status < 400,
      }
    );
    loginSubmitted = true;
    sesskey = getMoodleSesskey(authResponse.data);
    cookies = mergeCookies(cookies, authResponse.headers['set-cookie']);

    const pages = [];
    for (const report of moodleGradeReports) {
      const reportPage = await axios.get(report.url, {
        headers: {
          Cookie: cookies,
          'User-Agent': 'Mozilla/5.0',
        },
        timeout: 20000,
        maxRedirects: 0,
        validateStatus: (status) => status >= 200 && status < 400,
      });

      if (isMoodleLoginRedirect(reportPage.headers.location) || getMoodleLoginFormToken(reportPage.data)) {
        throw createMoodleLoginError();
      }

      cookies = mergeCookies(cookies, reportPage.headers['set-cookie']);
      sesskey = getMoodleSesskey(reportPage.data) || sesskey;
      if (!sesskey) {
        const error = new Error(`Moodle session key unavailable on ${report.subject} grade page`);
        error.code = 'MOODLE_PAGE_FORMAT_UNEXPECTED';
        throw error;
      }

      pages.push({
        subject: report.subject,
        module: report.module,
        coefficient: report.coefficient,
        html: reportPage.data || '',
      });
    }

    return pages;
  } finally {
    if (loginSubmitted && cookies && sesskey) await logoutMoodleSession(cookies, sesskey);
  }
}

async function logoutMoodleSession(cookies, sesskey) {
  if (!cookies) return;
  await axios.get(buildMoodleLogoutUrl(sesskey), {
    headers: { Cookie: cookies, 'User-Agent': 'Mozilla/5.0' },
    timeout: 20000,
    maxRedirects: 0,
    validateStatus: (status) => status >= 200 && status < 400,
  });
}

module.exports = {
  fetchMoodleGradePages,
  logoutMoodleSession,
  getMoodleSesskey,
  buildMoodleLogoutUrl,
  mergeCookies,
  isMoodleLoginRedirect,
  parseGradeRowsFromHtml,
  stripHtml,
};
