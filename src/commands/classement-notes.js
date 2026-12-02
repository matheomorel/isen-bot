const { randomUUID } = require('node:crypto');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} = require('discord.js');
const database = require('../services/database');
const entGrades = require('../services/entGrades');
const moodleGrades = require('../services/moodleGrades');
const { formatIsenName, getAssessmentOptions, getGradeRanking } = require('../services/gradeRanking');

const RANKING_PAGE_SIZE = 12;
const ASSESSMENTS_PER_PAGE = 24;
const SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_SESSIONS = 100;
const RANKING_ROLE_ID = '1576945426278654083';
const sessions = new Map();

function hasRankingRole(interaction) {
  const roles = interaction.member?.roles;
  if (roles?.cache?.has) return roles.cache.has(RANKING_ROLE_ID);
  if (Array.isArray(roles)) return roles.includes(RANKING_ROLE_ID);
  if (roles?.has) return roles.has(RANKING_ROLE_ID);
  return false;
}

async function loadStudents(credentialsList, source) {
  const students = [];
  const failures = [];
  const sourceName = source === 'educisen' ? 'Educ’ISEN' : 'ENT';
  let nextIndex = 0;
  const workerCount = Math.min(3, credentialsList.length);

  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < credentialsList.length) {
      const index = nextIndex;
      nextIndex += 1;
      const credentials = credentialsList[index];
      try {
        const grades = source === 'educisen'
          ? await moodleGrades.fetchMoodleGrades(credentials)
          : await entGrades.fetchEntGrades(credentials);
        students.push({
          discordId: credentials.discord_id,
          displayName: formatIsenName(credentials.isen_username),
          grades,
        });
      } catch (error) {
        failures.push(credentials.discord_id);
        console.error(`Échec de récupération des notes ${sourceName} (${credentials.discord_id}):`, error.message);
      }
    }
  }));

  return { students, failures };
}

function pruneSessions() {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(id);
  }
  while (sessions.size >= MAX_SESSIONS) {
    sessions.delete(sessions.keys().next().value);
  }
}

function getAssessmentPageOptions(session) {
  const start = session.assessmentPage * ASSESSMENTS_PER_PAGE;
  return session.assessments.slice(start, start + ASSESSMENTS_PER_PAGE);
}

function buildAssessmentSelect(session) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`classement-notes:select:${session.id}:${session.ownerId}`)
    .setPlaceholder('Choisis la moyenne générale ou une évaluation')
    .addOptions({
      label: 'Moyenne générale',
      description: 'Moyenne simple des notes ramenées sur 20',
      value: 'overall',
      default: session.selectedAssessment === null,
    });

  menu.addOptions(getAssessmentPageOptions(session).map((item, index) => {
    const assessmentIndex = session.assessmentPage * ASSESSMENTS_PER_PAGE + index;
    return {
      label: item.assessment.slice(0, 100),
      description: `${item.count} note(s) enregistrée(s)`.slice(0, 100),
      value: `assessment:${assessmentIndex}`,
      default: session.selectedAssessment === item.assessment,
    };
  }));

  return new ActionRowBuilder().addComponents(menu);
}

function buildPageButtons(session) {
  const ranking = getGradeRanking(session.students, session.selectedAssessment);
  const pageCount = Math.max(1, Math.ceil(ranking.length / RANKING_PAGE_SIZE));
  const rows = [];
  const rankingButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`classement-notes:rank:${session.id}:${session.ownerId}:prev`)
      .setLabel('Page précédente')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(session.page === 0),
    new ButtonBuilder()
      .setCustomId(`classement-notes:rank:${session.id}:${session.ownerId}:next`)
      .setLabel('Page suivante')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(session.page >= pageCount - 1)
  );
  rows.push(rankingButtons);

  const assessmentPageCount = Math.ceil(session.assessments.length / ASSESSMENTS_PER_PAGE);
  if (assessmentPageCount > 1) {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`classement-notes:assess:${session.id}:${session.ownerId}:prev`)
        .setLabel('Évaluations précédentes')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(session.assessmentPage === 0),
      new ButtonBuilder()
        .setCustomId(`classement-notes:assess:${session.id}:${session.ownerId}:next`)
        .setLabel('Évaluations suivantes')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(session.assessmentPage >= assessmentPageCount - 1)
    ));
  }
  return rows;
}

function buildRankingMessage(session) {
  const ranking = getGradeRanking(session.students, session.selectedAssessment);
  const pageCount = Math.max(1, Math.ceil(ranking.length / RANKING_PAGE_SIZE));
  const start = session.page * RANKING_PAGE_SIZE;
  const rows = ranking.slice(start, start + RANKING_PAGE_SIZE);
  const title = session.selectedAssessment
    ? `Classement ${session.sourceLabel} — ${session.selectedAssessment}`.slice(0, 256)
    : `Classement ${session.sourceLabel} — Moyenne générale`;
  const description = rows.length
    ? rows.map((student, index) =>
      `**${start + index + 1}. ${student.displayName}** — ${student.gradeText}`
    ).join('\n')
    : 'Aucune note exploitable pour ce classement.';
  const warning = session.failures.length
    ? `\n\n⚠️ Données incomplètes : ${session.failures.length} compte(s) n’ont pas pu être récupérés.`
    : '';
  const method = session.selectedAssessment
    ? 'Classement selon la note normalisée sur 20. Les notes affichées restent sur leur barème d’origine.'
    : 'Moyenne simple des évaluations disponibles, chacune ramenée sur 20.';

  return {
    embeds: [{
      color: 0x5865f2,
      title,
      description: `${method}\n\n${description}${warning}`.slice(0, 4096),
      footer: {
        text: `Page ${session.page + 1}/${pageCount} · ${ranking.length} élève(s) classé(s)`,
      },
    }],
    components: [
      buildAssessmentSelect(session),
      ...buildPageButtons(session),
    ],
  };
}

function getOwnedSession(interaction, sessionId, ownerId) {
  if (ownerId !== interaction.user.id) return null;
  const session = sessions.get(sessionId);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return session;
}

async function handleSelect(interaction) {
  const [, , sessionId, ownerId] = interaction.customId.split(':');
  const session = getOwnedSession(interaction, sessionId, ownerId);
  if (!session) {
    await interaction.reply({
      content: 'Cette session de classement a expiré. Relance `/classement-notes`.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!hasRankingRole(interaction)) {
    await interaction.reply({ content: 'Cette commande est réservée aux membres du rôle autorisé.', flags: MessageFlags.Ephemeral });
    return;
  }

  const value = interaction.values[0];
  if (value === 'overall') {
    session.selectedAssessment = null;
  } else if (value.startsWith('assessment:')) {
    const index = Number(value.slice('assessment:'.length));
    const assessment = session.assessments[index];
    if (!assessment) {
      await interaction.reply({ content: 'Cette évaluation n’est pas disponible.', flags: MessageFlags.Ephemeral });
      return;
    }
    session.selectedAssessment = assessment.assessment;
  } else {
    await interaction.reply({ content: 'Cette sélection n’est pas valide.', flags: MessageFlags.Ephemeral });
    return;
  }
  session.page = 0;
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  await interaction.update(buildRankingMessage(session));
}

async function handleButton(interaction) {
  const [, action, sessionId, ownerId, direction] = interaction.customId.split(':');
  const session = getOwnedSession(interaction, sessionId, ownerId);
  if (!session) {
    await interaction.reply({
      content: 'Cette session de classement a expiré. Relance `/classement-notes`.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!hasRankingRole(interaction)) {
    await interaction.reply({ content: 'Cette commande est réservée aux membres du rôle autorisé.', flags: MessageFlags.Ephemeral });
    return;
  }

  const offset = direction === 'next' ? 1 : -1;
  if (action === 'rank') {
    const count = getGradeRanking(session.students, session.selectedAssessment).length;
    const lastPage = Math.max(0, Math.ceil(count / RANKING_PAGE_SIZE) - 1);
    session.page = Math.max(0, Math.min(lastPage, session.page + offset));
  } else if (action === 'assess') {
    const lastPage = Math.max(0, Math.ceil(session.assessments.length / ASSESSMENTS_PER_PAGE) - 1);
    session.assessmentPage = Math.max(0, Math.min(lastPage, session.assessmentPage + offset));
  } else {
    await interaction.reply({ content: 'Cette action n’est pas valide.', flags: MessageFlags.Ephemeral });
    return;
  }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  await interaction.update(buildRankingMessage(session));
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('classement-notes')
    .setDescription('Affiche le classement des notes des comptes enregistrés')
    .addStringOption((option) =>
      option
        .setName('source')
        .setDescription('Choisis la plateforme de notes à classer')
        .setRequired(true)
        .addChoices(
          { name: 'ENT', value: 'ent' },
          { name: 'Educ’ISEN', value: 'educisen' }
        )
    ),

  async execute(interaction) {
    if (!hasRankingRole(interaction)) {
      await interaction.reply({
        content: 'Cette commande est réservée aux membres du rôle autorisé.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: 'Cette commande doit être utilisée dans un serveur.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const source = interaction.options?.getString('source') || 'ent';
    if (source !== 'ent' && source !== 'educisen') {
      await interaction.reply({
        content: 'Choisis une source de notes valide.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const credentials = database.getAllCredentials()
      .filter((entry) => entry.discord_id && entry.isen_username && entry.isen_password_encrypted);
    if (!credentials.length) {
      await interaction.editReply('Aucun compte avec des identifiants enregistrés.');
      return;
    }

    const { students, failures } = await loadStudents(credentials, source);
    if (!students.length) {
      const sourceName = source === 'educisen' ? 'Educ’ISEN' : 'ENT';
      await interaction.editReply(`Impossible de récupérer les notes ${sourceName} des ${credentials.length} comptes enregistrés.`);
      return;
    }

    pruneSessions();
    const id = randomUUID();
    const session = {
      id,
      ownerId: interaction.user.id,
      source,
      sourceLabel: source === 'educisen' ? 'Educ’ISEN' : 'ENT',
      students,
      failures,
      assessments: getAssessmentOptions(students),
      selectedAssessment: null,
      page: 0,
      assessmentPage: 0,
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    sessions.set(id, session);
    await interaction.editReply(buildRankingMessage(session));
  },

  handleSelect,
  handleButton,
};
