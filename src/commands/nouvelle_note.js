const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getCredentials, updateStudentState } = require('../services/database');
const { fetchMoodleGrades } = require('../services/moodleGrades');
const { getNewNotes, summarizeNotes } = require('../services/notesService');
const { buildNotesEmbed } = require('../utils/notesEmbed');

function parseGrades(value) {
  if (!value) return null;
  try {
    const grades = JSON.parse(value);
    return Array.isArray(grades) ? grades : null;
  } catch {
    return null;
  }
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('nouvelle_note')
    .setDescription('Vérifie si de nouvelles notes sont disponibles'),

  async execute(interaction) {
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
      const currentGrades = summarizeNotes(await fetchMoodleGrades(credentials));
      const previousGrades = parseGrades(credentials.last_known_grades);

      updateStudentState(interaction.user.id, {
        last_known_grades: JSON.stringify(currentGrades),
      });

      if (previousGrades === null) {
        await interaction.editReply(
          '✅ Premier relevé enregistré. Les prochaines vérifications signaleront les nouvelles notes.'
        );
        return;
      }

      const newNotes = getNewNotes(currentGrades, previousGrades);
      if (!newNotes.length) {
        await interaction.editReply('✅ Aucune nouvelle note depuis la dernière vérification.');
        return;
      }

      await interaction.editReply({
        content: `🆕 ${newNotes.length} nouvelle(s) note(s) trouvée(s).`,
        embeds: [buildNotesEmbed(newNotes, 'Nouvelles notes')],
      });
    } catch (error) {
      const status = error?.response?.status;
      if (status === 401 || error.code === 'MOODLE_AUTHENTICATION_FAILED') {
        await interaction.editReply('🔐 Moodle a refusé la connexion. Vérifie ton identifiant `prenom.nom` et ton mot de passe avec `/login`.');
      } else if (error.code === 'MOODLE_PAGE_FORMAT_UNEXPECTED') {
        console.error(`Format de page Moodle inattendu pour /nouvelle_note (${interaction.user.id}):`, error.message);
        await interaction.editReply('⚠️ Moodle a répondu, mais la page des notes ne contient pas les informations de session attendues.');
      } else if (status >= 500 || status === 429) {
        await interaction.editReply('⚠️ Moodle est actuellement inaccessible. Réessaie dans quelques instants.');
      } else {
        console.error(`Erreur /nouvelle_note pour ${interaction.user.id}:`, error?.message || error);
        await interaction.editReply('❌ Une erreur est survenue lors de la vérification des notes.');
      }
    }
  },
};
