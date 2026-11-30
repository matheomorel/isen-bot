require('dotenv').config();

const urls = require('./urls.json');
const entBaseUrl = (process.env.ENT_BASE_URL || urls.entBaseUrl).replace(/\/+$/, '');
function resolveUrl(baseUrl, route) {
  return new URL(route, `${baseUrl}/`).toString();
}

module.exports = {
  discordToken: process.env.DISCORD_TOKEN,
  clientId: process.env.DISCORD_CLIENT_ID,
  guildId: process.env.DISCORD_GUILD_ID,
  encryptionKey: process.env.ENCRYPTION_KEY,
  entBaseUrl,
  entLoginUrl: resolveUrl(entBaseUrl, urls.entLoginPath),
  entGradesUrl: resolveUrl(entBaseUrl, urls.entGradesPath),
  planningIcsPath: urls.planningIcsPath,
  adminUserId: process.env.DISCORD_ADMIN_USER_ID,
  studentCategoryName: process.env.STUDENT_CATEGORY_NAME || 'Espaces élèves',
  timezone: process.env.TIMEZONE || 'Europe/Paris',
  dbPath: process.env.DB_PATH || './database/isen.sqlite',
};
