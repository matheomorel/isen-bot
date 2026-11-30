const { SlashCommandBuilder } = require('discord.js');
const { getCredentials, updateStudentState } = require('../services/database');
const { fetchEntGrades } = require('../services/entGrades');
const { summarizeNotes } = require('../services/notesService');
const { buildNotesEmbed } = require('../utils/notesEmbed');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('note')
    .setDescription('Affiche tes notes classées par matière'),

  async execute(interaction) {
    const credentials = getCredentials(interaction.user.id);
    if (!credentials?.isen_username || !credentials?.isen_password_encrypted) {
      await interaction.reply({
        content: "❌ Ton compte n'est pas encore connecté. Utilise d'abord `/login`.",
      });
      return;
    }

    await interaction.deferReply();
    try {
      const notes = summarizeNotes(await fetchEntGrades(credentials));
      updateStudentState(interaction.user.id, {
        last_known_grades: JSON.stringify(notes),
      });
      await interaction.editReply({
        embeds: [buildNotesEmbed(notes)],
      });
    } catch (error) {
      const status = error?.response?.status;
      if (status === 401 || error.code === 'ENT_AUTHENTICATION_FAILED') {
        await interaction.editReply('🔐 L’ENT a refusé la connexion. Vérifie ton identifiant `prenom.nom` et ton mot de passe avec `/login`.');
      } else if (error.code === 'ENT_PAGE_FORMAT_UNEXPECTED') {
        console.error(`Format de page ENT inattendu pour /note (${interaction.user.id}):`, error.message);
        await interaction.editReply('⚠️ L’ENT a répondu, mais la page des notes ne contient pas les informations attendues.');
      } else if (status >= 500 || status === 429) {
        await interaction.editReply('⚠️ L’ENT est actuellement inaccessible. Réessaie dans quelques instants.');
      } else {
        console.error(`Erreur /note pour ${interaction.user.id}:`, error?.message || error);
        await interaction.editReply('❌ Une erreur est survenue lors de la récupération de tes notes.');
      }
    }
  },
};
