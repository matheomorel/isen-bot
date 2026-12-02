const { randomUUID } = require('node:crypto');
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getCredentials, updateStudentState } = require('../services/database');
const { moodleModules } = require('../config');
const entGrades = require('../services/entGrades');
const moodleGrades = require('../services/moodleGrades');
const { summarizeNotes } = require('../services/notesService');
const {
  buildNotesHomeEmbed,
  buildModuleNotesEmbed,
  buildNotesModuleMenu,
  buildNotesSubjectMenu,
  buildSubjectNotesEmbed,
  buildNotesBackButton,
} = require('../utils/notesEmbed');

const NOTE_SESSION_TTL_MS = 30 * 60 * 1000;
const noteSessions = new Map();

function pruneNoteSessions() {
  const now = Date.now();
  for (const [id, session] of noteSessions) {
    if (session.expiresAt <= now) noteSessions.delete(id);
  }
  while (noteSessions.size >= 500) {
    noteSessions.delete(noteSessions.keys().next().value);
  }
}

function getErrorMessage(error, userId, commandName, source) {
  const status = error?.response?.status;
  const isMoodle = source === 'educisen';
  const sourceName = isMoodle ? 'Educ’ISEN' : 'ENT';
  const authenticationError = isMoodle
    ? error.code === 'MOODLE_AUTHENTICATION_FAILED'
    : error.code === 'ENT_AUTHENTICATION_FAILED';
  const formatError = isMoodle
    ? error.code === 'MOODLE_PAGE_FORMAT_UNEXPECTED'
    : error.code === 'ENT_PAGE_FORMAT_UNEXPECTED';

  if (status === 401 || authenticationError) {
    return `🔐 ${sourceName} a refusé la connexion. Vérifie ton identifiant \`prenom.nom\` et ton mot de passe avec \`/login\`.`;
  }
  if (formatError) {
    console.error(`Format de page ${sourceName} inattendu pour /${commandName} (${userId}):`, error.message);
    return `⚠️ ${sourceName} a répondu, mais la page des notes ne contient pas les informations attendues.`;
  }
  if (status >= 500 || status === 429) {
    return `⚠️ ${sourceName} est actuellement inaccessible. Réessaie dans quelques instants.`;
  }
  console.error(`Erreur /${commandName} pour ${userId}:`, error?.message || error);
  return '❌ Une erreur est survenue lors de la récupération de tes notes.';
}

function buildModules(grades = [], averages = [], source = 'ent') {
  if (source === 'educisen') {
    return moodleModules.map((module) => ({
      name: module.name,
      subjects: module.subjects.map(({ name, coefficient }) => ({ name, coefficient })),
    }));
  }

  const subjects = [...new Set([
    ...(grades || []).map((grade) => grade.subject),
    ...(averages || []).map((average) => average.subject),
  ].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'fr'))
    .map((name) => ({ name, coefficient: 1 }));
  return subjects.length
    ? [{ name: 'Notes de l’ENT', subjects }]
    : [];
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('notes')
    .setDescription('Affiche tes notes par matière dans un menu privé')
    .addStringOption((option) =>
      option
        .setName('source')
        .setDescription('Choisis la plateforme où récupérer tes notes')
        .setRequired(true)
        .addChoices(
          { name: 'ENT', value: 'ent' },
          { name: 'Educ’ISEN', value: 'educisen' }
        )
    ),

  async execute(interaction) {
    const source = interaction.options?.getString('source') || 'ent';
    if (source !== 'ent' && source !== 'educisen') {
      await interaction.reply({
        content: 'Choisis une source de notes valide.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const credentials = getCredentials(interaction.user.id);
    if (!credentials?.isen_username || !credentials?.isen_password_encrypted) {
      await interaction.reply({
        content: "❌ Ton compte n'est pas encore connecté. Utilise d'abord `/login`.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const { grades: rawGrades, averages = [] } = source === 'educisen'
        ? { grades: await moodleGrades.fetchMoodleGrades(credentials), averages: [] }
        : await entGrades.fetchEntGradeData(credentials);
      const grades = summarizeNotes(rawGrades);
      if (source === 'ent') {
        updateStudentState(interaction.user.id, {
          last_known_grades: JSON.stringify(grades),
        });
      }
      let sessionId;
      const modules = buildModules(grades, averages, source);

      if (modules.length) {
        pruneNoteSessions();
        sessionId = randomUUID();
        noteSessions.set(sessionId, {
          ownerId: interaction.user.id,
          grades,
          averages,
          modules,
          source,
          sourceLabel: source === 'educisen' ? 'Educ’ISEN' : 'ENT',
          expiresAt: Date.now() + NOTE_SESSION_TTL_MS,
        });
      }

      await interaction.editReply({
        embeds: [buildNotesHomeEmbed(
          modules,
          averages,
          grades,
          source === 'educisen' ? 'Educ’ISEN' : 'ENT'
        )],
        components: sessionId
          ? buildNotesModuleMenu(modules, interaction.user.id, sessionId)
          : [],
      });
    } catch (error) {
      await interaction.editReply(getErrorMessage(error, interaction.user.id, 'notes', source));
    }
  },

  async handleModuleSelection(interaction) {
    await interaction.deferUpdate();
    const [, ownerId, sessionId] = interaction.customId.split(':');
    if (ownerId !== interaction.user.id) {
      await interaction.followUp({
        content: '❌ Ce menu de notes ne t’est pas destiné.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const session = noteSessions.get(sessionId);
    if (!session || session.expiresAt <= Date.now()) {
      noteSessions.delete(sessionId);
      await interaction.editReply({
        content: '⌛ Cette sélection de notes a expiré. Relance `/notes` pour afficher tes notes.',
        embeds: [],
        components: [],
      });
      return;
    }

    const moduleIndex = Number(interaction.values[0]);
    const module = session.modules[moduleIndex];
    if (!Number.isInteger(moduleIndex) || !module) {
      await interaction.followUp({
        content: '❌ Ce module ne fait pas partie de cette sélection.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    try {
      await interaction.editReply({
        embeds: [buildModuleNotesEmbed(module, session.averages, session.grades)],
        components: [
          ...buildNotesSubjectMenu(module.subjects, ownerId, sessionId, moduleIndex),
          ...buildNotesBackButton(`notes-back-home:${ownerId}:${sessionId}`, 'Retour à l’accueil'),
        ],
      });
    } catch (error) {
      console.error(`Erreur de sélection du module pour ${interaction.user.id}:`, error?.message || error);
      await interaction.editReply({
        content: '❌ Une erreur est survenue lors de l’affichage de ce module.',
        embeds: [],
        components: [],
      });
    }
  },

  async handleSubjectSelection(interaction) {
    await interaction.deferUpdate();
    const [, ownerId, sessionId, rawModuleIndex] = interaction.customId.split(':');
    if (ownerId !== interaction.user.id) {
      await interaction.followUp({
        content: '❌ Ce menu de notes ne t’est pas destiné.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const session = noteSessions.get(sessionId);
    if (!session || session.expiresAt <= Date.now()) {
      noteSessions.delete(sessionId);
      await interaction.editReply({
        content: '⌛ Cette sélection de notes a expiré. Relance `/notes` pour afficher tes notes.',
        embeds: [],
        components: [],
      });
      return;
    }

    const moduleIndex = Number(rawModuleIndex);
    const module = session.modules[moduleIndex];
    if (!Number.isInteger(moduleIndex) || !module) {
      await interaction.followUp({
        content: '❌ Ce module ne fait pas partie de cette sélection.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const subject = interaction.values[0];
    const subjectConfig = module.subjects.find((item) => item.name === subject);
    if (!subjectConfig) {
      await interaction.followUp({
        content: '❌ Cette matière ne fait pas partie de cette sélection.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    try {
      const subjectNotes = session.grades.filter((grade) => grade.subject === subject);
      const subjectAverages = session.averages.filter((average) => average.subject === subject);
      const subjectEmbed = buildSubjectNotesEmbed(
        subjectNotes,
        subject,
        subjectAverages,
        session.sourceLabel
      );
      if (!subjectNotes.length && !subjectAverages.length) {
        subjectEmbed.setDescription(
          `Aucune note ni moyenne disponible pour cette matière dans ${session.sourceLabel} pour le moment.`
        );
      }
      await interaction.editReply({
        embeds: [subjectEmbed],
        components: buildNotesBackButton(
          `notes-back-module:${ownerId}:${sessionId}:${moduleIndex}`,
          `Retour à ${module.name}`.slice(0, 80)
        ),
      });
    } catch (error) {
      console.error(`Erreur de sélection des notes pour ${interaction.user.id}:`, error?.message || error);
      await interaction.editReply({
        content: '❌ Une erreur est survenue lors de l’affichage de cette matière.',
        embeds: [],
        components: [],
      });
    }
  },

  async handleBackButton(interaction) {
    await interaction.deferUpdate();
    const [action, ownerId, sessionId, rawModuleIndex] = interaction.customId.split(':');
    if (ownerId !== interaction.user.id) {
      await interaction.followUp({
        content: '❌ Ce menu de notes ne t’est pas destiné.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const session = noteSessions.get(sessionId);
    if (!session || session.expiresAt <= Date.now()) {
      noteSessions.delete(sessionId);
      await interaction.editReply({
        content: '⌛ Cette sélection de notes a expiré. Relance `/notes` pour afficher tes notes.',
        embeds: [],
        components: [],
      });
      return;
    }

    if (action === 'notes-back-home') {
      await interaction.editReply({
        content: '',
        embeds: [buildNotesHomeEmbed(
          session.modules,
          session.averages,
          session.grades,
          session.sourceLabel
        )],
        components: buildNotesModuleMenu(session.modules, ownerId, sessionId),
      });
      return;
    }

    const moduleIndex = Number(rawModuleIndex);
    const module = session.modules[moduleIndex];
    if (action !== 'notes-back-module' || !Number.isInteger(moduleIndex) || !module) {
      await interaction.followUp({
        content: '❌ Cette destination ne fait pas partie de cette sélection.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.editReply({
      content: '',
      embeds: [buildModuleNotesEmbed(module, session.averages, session.grades)],
      components: [
        ...buildNotesSubjectMenu(module.subjects, ownerId, sessionId, moduleIndex),
        ...buildNotesBackButton(`notes-back-home:${ownerId}:${sessionId}`, 'Retour à l’accueil'),
      ],
    });
  },
};
