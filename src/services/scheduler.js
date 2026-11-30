const cron = require('node-cron');
const { EmbedBuilder } = require('discord.js');
const { timezone, guildId } = require('../config');
const { getAllCredentials, updateStudentState, deleteCredentials } = require('./database');
const { fetchPlanning, isRetryablePlanningError } = require('./planningService');
const { fetchEntGrades, isRetryableEntError } = require('./entGrades');
const { getNewNotes, summarizeNotes } = require('./notesService');
const { buildDailyPlanningEmbed } = require('../utils/embedBuilder');
const { ensureStudentChannel, deleteStudentChannel } = require('./studentSpace');

function parseJson(value, fallback) {
  try { return JSON.parse(value); } catch { return fallback; }
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const DAILY_PLANNING_RETRY_DELAYS = [60_000, 5 * 60_000, 15 * 60_000];
const ENT_SYNC_RETRY_DELAYS = [5 * 60_000, 15 * 60_000, 30 * 60_000];

function gradeEmbed(grade) {
  const embed = new EmbedBuilder().setTitle('📝 Nouvelle note').setColor(0x2f855a);
  const details = [
    ['Matière / évaluation', `${grade.subject || 'Matière'} — ${grade.assessment || grade.name || grade.code || 'Évaluation'}`],
    ['Note', `${grade.grade ?? grade.note ?? 'Non précisée'}${grade.max_grade !== null && grade.max_grade !== undefined ? ` / ${grade.max_grade}` : ''}`],
    ['Date', grade.date || 'Non précisée'],
    ['Enseignant(s)', Array.isArray(grade.teachers) ? grade.teachers.join(', ') : grade.teachers],
    ['Commentaire', grade.comments],
    ['Motif d’absence', grade.absenceReason],
  ].filter(([, value]) => value !== undefined && value !== null && String(value).trim());
  embed.addFields(details.map(([name, value]) => ({ name, value: String(value).slice(0, 1024) })));
  return embed;
}

async function getChannel(client, channelId) {
  if (!channelId) return null;
  try { return await client.channels.fetch(channelId); } catch { return null; }
}

async function pollStudent(client, credentials, retryAttempt = 0) {
  const channel = await getChannel(client, credentials.channel_id);
  if (!channel) return;

  let grades;
  try {
    grades = await fetchEntGrades(credentials);
  } catch (error) {
    if (error.response && error.response.status === 401) {
      await channel.send({
        content: `<@${credentials.discord_id}> tes identifiants ISEN ne fonctionnent plus. Utilise /login après avoir vérifié ton mot de passe.`,
        allowedMentions: { users: [credentials.discord_id] },
      });
      deleteCredentials(credentials.discord_id);
      return;
    }

    const totalAttempts = ENT_SYNC_RETRY_DELAYS.length + 1;
    console.error(`Erreur de synchronisation ${credentials.discord_id} (tentative ${retryAttempt + 1}/${totalAttempts}):`, error.message);
    if (!isRetryableEntError(error) || retryAttempt >= ENT_SYNC_RETRY_DELAYS.length) return;

    const delay = ENT_SYNC_RETRY_DELAYS[retryAttempt];
    console.warn(`Nouvelle tentative de synchronisation ENT pour ${credentials.discord_id} dans ${delay / 60_000} min`);
    setTimeout(() => {
      pollStudent(client, credentials, retryAttempt + 1);
    }, delay).unref();
    return;
  }

  try {
    const previousGrades = parseJson(credentials.last_known_grades, []);
    const firstPoll = !credentials.monitoring_initialized;
    const currentGrades = summarizeNotes(grades);
    const newGrades = firstPoll ? [] : getNewNotes(currentGrades, previousGrades);
    if (newGrades.length) for (const grade of newGrades) await channel.send({ embeds: [gradeEmbed(grade)] });
    updateStudentState(credentials.discord_id, {
      last_known_grades: JSON.stringify(currentGrades),
      monitoring_initialized: 1,
    });
  } catch (error) {
    console.error(`Erreur de traitement des notes ${credentials.discord_id}:`, error.message);
  }
}

async function sendDailyPlanning(client, credentials, retryAttempt = 0) {
  const channel = await getChannel(client, credentials.channel_id);
  if (!channel) return;

  let events;
  try {
    events = await fetchPlanning(credentials.isen_username);
  } catch (error) {
    const totalAttempts = DAILY_PLANNING_RETRY_DELAYS.length + 1;
    console.error(`Erreur de planning quotidien ${credentials.discord_id} (tentative ${retryAttempt + 1}/${totalAttempts}):`, error.message);
    if (!isRetryablePlanningError(error) || retryAttempt >= DAILY_PLANNING_RETRY_DELAYS.length) return;

    const delay = DAILY_PLANNING_RETRY_DELAYS[retryAttempt];
    console.warn(`Nouvelle tentative de planning pour ${credentials.discord_id} dans ${delay / 60_000} min`);
    setTimeout(() => {
      sendDailyPlanning(client, credentials, retryAttempt + 1);
    }, delay).unref();
    return;
  }

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  try {
    await channel.send({ content: `<@${credentials.discord_id}>`, embeds: [buildDailyPlanningEmbed(events, tomorrow)], allowedMentions: { users: [credentials.discord_id] } });
  } catch (error) {
    console.error(`Erreur d'envoi du planning quotidien ${credentials.discord_id}:`, error.message);
  }
}

async function provisionMissingSpaces(client) {
  const guild = guildId ? client.guilds.cache.get(guildId) : client.guilds.cache.first();
  if (!guild) return;
  for (const credentials of getAllCredentials()) {
    if (credentials.channel_id) continue;
    try {
      const member = await guild.members.fetch(credentials.discord_id);
      const channel = await ensureStudentChannel(guild, member.user, credentials.isen_username);
      updateStudentState(credentials.discord_id, { channel_id: channel.id });
    } catch (error) {
      if (error.code === 10007) {
        await deleteStudentChannel(client, credentials.channel_id, credentials.discord_id);
        deleteCredentials(credentials.discord_id);
        console.log(`Compte supprimé car le membre ${credentials.discord_id} a quitté le serveur`);
      } else {
        console.error(`Impossible de créer l'espace ${credentials.discord_id}:`, error.message);
      }
    }
  }
}

function startScheduler(client) {
  provisionMissingSpaces(client);
  cron.schedule('5 * * * *', async () => {
    for (const credentials of getAllCredentials()) await pollStudent(client, credentials);
  }, { timezone });
  cron.schedule('0 0 * * *', async () => {
    const credentialsList = getAllCredentials();
    for (let index = 0; index < credentialsList.length; index += 1) {
      if (index > 0) await wait(2000);
      if (credentialsList[index].daily_planning_enabled) {
        await sendDailyPlanning(client, credentialsList[index]);
      }
    }
  }, { timezone });
  console.log(`Scheduler élève actif (${timezone})`);
}

module.exports = { startScheduler };