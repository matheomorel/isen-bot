const {
  fetchMoodleGradePages,
  parseGradeRowsFromHtml,
} = require('./moodleBrowser');

async function fetchMoodleGrades(credentials) {
  const pages = await fetchMoodleGradePages(credentials);
  return pages.flatMap((page) => parseGradeRowsFromHtml(page.html, page.subject));
}

module.exports = { fetchMoodleGrades };
