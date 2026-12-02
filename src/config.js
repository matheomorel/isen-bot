require('dotenv').config();

const urls = require('./urls.json');
const entBaseUrl = (process.env.ENT_BASE_URL || urls.entBaseUrl).replace(/\/+$/, '');
const moodleBaseUrl = (process.env.MOODLE_BASE_URL || urls.moodleBaseUrl).replace(/\/+$/, '');

function resolveUrl(baseUrl, route) {
  return new URL(route, `${baseUrl}/`).toString();
}

const moodleModules = urls.moodleModules.map((module) => ({
  ...module,
  subjects: module.subjects.map((subject) => {
    if (!subject.url) return { ...subject };
    const reportUrl = new URL(subject.url);
    return {
      ...subject,
      url: new URL(`${reportUrl.pathname}${reportUrl.search}`, `${moodleBaseUrl}/`).toString(),
    };
  }),
}));
const moodleGradeReports = moodleModules.flatMap((module) =>
  module.subjects
    .filter((subject) => subject.url)
    .map((subject) => ({
      subject: subject.name,
      module: module.name,
      coefficient: subject.coefficient,
      url: subject.url,
    }))
);

module.exports = {
  discordToken: process.env.DISCORD_TOKEN,
  clientId: process.env.DISCORD_CLIENT_ID,
  guildId: process.env.DISCORD_GUILD_ID,
  encryptionKey: process.env.ENCRYPTION_KEY,
  entBaseUrl,
  entLoginUrl: resolveUrl(entBaseUrl, urls.entLoginPath),
  entGradesUrl: resolveUrl(entBaseUrl, urls.entGradesPath),
  planningIcsPath: urls.planningIcsPath,
  moodleBaseUrl,
  moodleLoginUrl: resolveUrl(moodleBaseUrl, urls.moodleLoginPath),
  moodleModules,
  moodleGradeReports,
  moodleLogoutUrl: resolveUrl(moodleBaseUrl, urls.moodleLogoutPath),
  adminUserId: process.env.DISCORD_ADMIN_USER_ID,
  studentCategoryName: process.env.STUDENT_CATEGORY_NAME || 'Espaces élèves',
  timezone: process.env.TIMEZONE || 'Europe/Paris',
  dbPath: process.env.DB_PATH || './database/isen.sqlite',
};
