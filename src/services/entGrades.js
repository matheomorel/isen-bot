const axios = require('axios');
const { entGradesUrl } = require('../config');
const { decrypt } = require('../utils/encryption');
const { createEntSession, logoutEntSession, getViewState } = require('./entAuth');

function stripHtml(value = '') {
  return String(value)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&eacute;/gi, 'é')
    .replace(/&Eacute;/gi, 'É')
    .replace(/&egrave;/gi, 'è')
    .replace(/&agrave;/gi, 'à')
    .replace(/&ccedil;/gi, 'ç')
    .replace(/&ocirc;/gi, 'ô')
    .replace(/&ucirc;/gi, 'û')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeNumber(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = String(raw).replace(/\(.*?\)/g, '').replace(/[^0-9,.-]/g, '').replace(',', '.');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  const numeric = Number(cleaned);
  return Number.isFinite(numeric) ? numeric : null;
}

function normalizeHeader(value) {
  return stripHtml(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function extractDate(text) {
  const dateMatch = String(text).match(/\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2})\b/);
  return dateMatch ? dateMatch[1] : '';
}

const ENT_SUBJECT_CODE_MAP = [
  [/ELECTRO/i, 'Électronique appliquée'],
  [/MATHS/i, 'Mathématiques'],
  [/CYBERCAMP/i, 'CyberCamp'],
  [/ARCHIOS/i, 'Architecture des OS Level 1'],
  [/LINUX/i, 'Linux'],
  [/ALGO/i, 'Algorithmie'],
  [/ALGEBRE/i, 'Algèbre'],
  [/ANGL/i, 'Anglais'],
  [/CYBER/i, 'Cybersécurité'],
  [/RES[e]?AU/i, 'Réseaux'],
];

function inferEntSubject(epreuveCode) {
  const code = stripHtml(epreuveCode);
  for (const [pattern, subject] of ENT_SUBJECT_CODE_MAP) {
    if (pattern.test(code)) return subject;
  }
  return code || 'Matière';
}

function parseEntGradeRowsFromHtml(html) {
  const results = [];
  const tables = [...String(html).matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
  const tableContents = tables.length ? tables.map((table) => table[1]) : [String(html)];

  function extractCells(rowHtml) {
    return [...String(rowHtml).matchAll(/<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)]
      .map((match) => stripHtml(match[1]));
  }

  function extractRows(tableHtml) {
    const tbodyMatch = String(tableHtml).match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i);
    const source = tbodyMatch ? tbodyMatch[1] : String(tableHtml);
    return [...source.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((match) => match[1]);
  }

  function findColumn(headers, patterns) {
    return headers.findIndex((header) => patterns.some((pattern) => pattern.test(header)));
  }

  for (const table of tableContents) {
    const firstRowMatch = String(table).match(/<tr\b[^>]*>([\s\S]*?)<\/tr>/i);
    if (!firstRowMatch) continue;

    const ariaHeaders = [...firstRowMatch[1].matchAll(/<th\b[^>]*aria-label="([^"]*)"[^>]*>/gi)]
      .map((match) => normalizeHeader(match[1]));
    const headers = ariaHeaders.length
      ? ariaHeaders
      : extractCells(firstRowMatch[1]).map(normalizeHeader);
    const hasEntColumns = findColumn(headers, [/^epreuve$/, /epreuve/]) >= 0
      && findColumn(headers, [/^libelle$/, /libelle/]) >= 0
      && findColumn(headers, [/^note$/, /note/]) >= 0
      && findColumn(headers, [/^classe$/]) >= 0;
    if (!hasEntColumns) continue;

    const epreuveIndex = findColumn(headers, [/^epreuve$/, /epreuve/]);
    const labelIndex = findColumn(headers, [/^libelle$/, /libelle/]);
    const gradeIndex = findColumn(headers, [/^note$/, /note/]);
    const classIndex = findColumn(headers, [/^classe$/, /classe/]);
    const minIndex = findColumn(headers, [/^min$/, /minimum/]);
    const maxIndex = findColumn(headers, [/^max$/, /^maximum$/, /maximum/]);
    const dateIndex = findColumn(headers, [/^date$/, /date/]);

    for (const rowHtml of extractRows(table)) {
      const cells = extractCells(rowHtml);
      if (!cells.length) continue;
      const epreuve = epreuveIndex >= 0 ? cells[epreuveIndex] : '';
      const assessment = labelIndex >= 0 ? cells[labelIndex] : '';
      const gradeCell = gradeIndex >= 0 ? cells[gradeIndex] : '';
      const gradeFraction = gradeCell.match(/(\d+(?:[.,]\d+)?)\s*(?:\/|sur)\s*(\d+(?:[.,]\d+)?)/i);
      const grade = normalizeNumber(gradeFraction?.[1] || gradeCell);
      const classCell = classIndex >= 0 ? cells[classIndex] : '';
      const classFraction = classCell.match(/(\d+(?:[.,]\d+)?)\s*(?:\/|sur)\s*(\d+(?:[.,]\d+)?)/i);
      const classAverage = normalizeNumber(classFraction?.[1] || classCell);
      const classMin = minIndex >= 0 ? normalizeNumber(cells[minIndex]) : null;
      const classMax = maxIndex >= 0 ? normalizeNumber(cells[maxIndex]) : null;
      const date = dateIndex >= 0 ? extractDate(cells[dateIndex]) : '';
      if (grade === null) continue;

      const subject = inferEntSubject(epreuve);
      results.push({
        subject,
        assessment: assessment || 'Épreuve',
        grade,
        max_grade: 20,
        class_average: classAverage,
        class_min: classMin,
        class_max: classMax,
        date,
        code: `${epreuve || subject}:${assessment || 'Épreuve'}:${date}`,
      });
    }
  }

  if (results.length) return results;

  // Fallback for pages or tests that expose generic named columns.
  for (const table of tableContents) {
    const rows = [...String(table).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
    let headers = [];
    for (const row of rows) {
      const cells = extractCells(row[1]);
      if (!cells.length) continue;
      const normalized = cells.map(normalizeHeader);
      if (normalized.some((text) => /matiere|epreuve|libelle|note|moyenne|date/.test(text))) {
        headers = normalized;
        continue;
      }
      if (!headers.length) continue;

      const subjectIndex = findColumn(headers, [/^matiere$/, /matiere|discipline|module|unite/]);
      let assessmentIndex = findColumn(headers, [/^libelle$/]);
      if (assessmentIndex < 0) {
        assessmentIndex = findColumn(headers, [/libelle|epreuve|evaluation/]);
      }
      const gradeIndex = findColumn(headers, [/^note$/, /note/]);
      const classIndex = findColumn(headers, [/classe/, /moyenne/]);
      const minIndex = findColumn(headers, [/^min$/, /minimum/]);
      const maxIndex = findColumn(headers, [/^max$/, /maximum/]);
      const dateIndex = findColumn(headers, [/^date$/, /date/]);
      const subject = subjectIndex >= 0 ? cells[subjectIndex] : '';
      const assessment = assessmentIndex >= 0 ? cells[assessmentIndex] : '';
      const gradeCell = gradeIndex >= 0 ? cells[gradeIndex] : '';
      const fraction = gradeCell.match(/(\d+(?:[.,]\d+)?)\s*(?:\/|sur)\s*(\d+(?:[.,]\d+)?)/i);
      const grade = normalizeNumber(fraction?.[1] || gradeCell);
      const classCell = classIndex >= 0 ? cells[classIndex] : '';
      const classFraction = classCell.match(/(\d+(?:[.,]\d+)?)\s*(?:\/|sur)\s*(\d+(?:[.,]\d+)?)/i);
      const classAverage = normalizeNumber(classFraction?.[1] || classCell);
      const classMin = minIndex >= 0 ? normalizeNumber(cells[minIndex]) : null;
      const classMax = maxIndex >= 0 ? normalizeNumber(cells[maxIndex]) : null;
      const date = dateIndex >= 0 ? extractDate(cells[dateIndex]) : '';
      if (grade === null) continue;
      results.push({
        subject: subject || 'Matière',
        assessment: assessment || 'Épreuve',
        grade,
        max_grade: 20,
        class_average: classAverage,
        class_min: classMin,
        class_max: classMax,
        date,
        code: `${subject || 'Matière'}:${assessment || 'Épreuve'}:${date}`,
      });
    }
  }
  return results;
}

async function fetchEntGrades(credentials) {
  const password = decrypt(credentials.isen_password_encrypted);
  const session = await createEntSession(credentials.isen_username, password);
  try {
    const homeResponse = await axios.get(entGradesUrl, {
      headers: { Cookie: session.cookies, 'User-Agent': 'Mozilla/5.0' },
      timeout: 20000,
      maxRedirects: 0,
      validateStatus: (status) => status >= 200 && status < 400,
    });
    const homeHtml = String(homeResponse.data || '');
    if (/id=["']formulaireSpring["']|name=["']username["']/.test(homeHtml)) {
      const error = new Error('ENT rejected the saved username or password');
      error.code = 'ENT_AUTHENTICATION_FAILED';
      throw error;
    }

    const homeViewState = getViewState(homeHtml);
    if (!homeViewState) {
      const error = new Error('ENT grade page ViewState unavailable');
      error.code = 'ENT_PAGE_FORMAT_UNEXPECTED';
      throw error;
    }

    const submenuResponse = await axios.post(entGradesUrl, new URLSearchParams({
      form: 'form',
      'form:j_idt45': 'form:j_idt45',
      'webscolaapp.Sidebar.ID_SUBMENU': '741312',
      'javax.faces.partial.ajax': 'true',
      'javax.faces.source': 'form:j_idt45',
      'javax.faces.partial.execute': 'form:j_idt45',
      'javax.faces.partial.render': 'form:sidebar',
      'javax.faces.ViewState': homeViewState,
    }).toString(), {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Faces-Request': 'partial/ajax',
        Cookie: session.cookies,
        'User-Agent': 'Mozilla/5.0',
      },
      timeout: 20000,
      maxRedirects: 0,
      validateStatus: (status) => status >= 200 && status < 400,
    });

    const submenuHtml = String(submenuResponse.data || '');
    const submenuViewStateMatch = submenuHtml.match(
      /<update id="j_id1:javax\.faces\.ViewState:0"><!\[CDATA\[([\s\S]*?)\]\]><\/update>/
    );
    const submenuViewState = submenuViewStateMatch?.[1] || getViewState(submenuHtml);
    if (!submenuViewState) {
      const error = new Error('ENT Scolarité ViewState unavailable');
      error.code = 'ENT_PAGE_FORMAT_UNEXPECTED';
      throw error;
    }

    const gradesResponse = await axios.post(entGradesUrl, new URLSearchParams({
      form: 'form',
      'form:sidebar': 'form:sidebar',
      'form:sidebar_menuid': '2_1',
      'javax.faces.ViewState': submenuViewState,
    }).toString(), {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: session.cookies,
        'User-Agent': 'Mozilla/5.0',
      },
      timeout: 20000,
      maxRedirects: 5,
      validateStatus: (status) => status >= 200 && status < 400,
    });

    const html = String(gradesResponse.data || '');
    if (/id=["']formulaireSpring["']|name=["']username["']/.test(html)) {
      const error = new Error('ENT rejected the saved username or password');
      error.code = 'ENT_AUTHENTICATION_FAILED';
      throw error;
    }
    if (!/<table\b/i.test(html)) {
      const error = new Error('ENT grade page does not contain a grade table');
      error.code = 'ENT_PAGE_FORMAT_UNEXPECTED';
      throw error;
    }

    return parseEntGradeRowsFromHtml(html);
  } finally {
    await logoutEntSession(session);
  }
}

const GRADE_DATA_CACHE_TTL_MS = 60 * 1000;
const MAX_GRADE_DATA_CACHE_ENTRIES = 500;
const gradeDataCache = new Map();
const pendingGradeDataRequests = new Map();

async function loadEntGradeData(credentials) {
  const grades = await fetchEntGrades(credentials);
  return {
    grades,
    averages: grades
      .filter((grade) =>
        [grade.class_average, grade.class_min, grade.class_max].some(Number.isFinite)
      )
      .map((grade) => ({
        subject: grade.subject,
        category: 'classe',
        label: 'Moyenne de classe',
        assessment: grade.assessment,
        grade: grade.class_average,
        max_grade: 20,
        class_min: grade.class_min,
        class_max: grade.class_max,
      })),
  };
}

async function fetchEntGradeData(credentials) {
  const cacheKey = credentials.discord_id;
  if (!cacheKey) return loadEntGradeData(credentials);

  const cached = gradeDataCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  gradeDataCache.delete(cacheKey);

  const pendingRequest = pendingGradeDataRequests.get(cacheKey);
  if (pendingRequest) return pendingRequest;

  const request = loadEntGradeData(credentials);
  pendingGradeDataRequests.set(cacheKey, request);
  try {
    const data = await request;
    gradeDataCache.set(cacheKey, {
      data,
      expiresAt: Date.now() + GRADE_DATA_CACHE_TTL_MS,
    });
    while (gradeDataCache.size > MAX_GRADE_DATA_CACHE_ENTRIES) {
      gradeDataCache.delete(gradeDataCache.keys().next().value);
    }
    return data;
  } finally {
    if (pendingGradeDataRequests.get(cacheKey) === request) {
      pendingGradeDataRequests.delete(cacheKey);
    }
  }
}

function isRetryableEntError(error) {
  const retryableCodes = ['ECONNRESET', 'ECONNABORTED', 'ETIMEDOUT', 'EAI_AGAIN', 'ERR_NETWORK'];
  return retryableCodes.includes(error?.code)
    || (error?.response?.status >= 500);
}

module.exports = {
  fetchEntGrades,
  fetchEntGradeData,
  isRetryableEntError,
  parseEntGradeRowsFromHtml,
  stripHtml,
};
