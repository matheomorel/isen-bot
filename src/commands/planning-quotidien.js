const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const {
  getCredentials,
  setDailyPlanningEnabled,
} = require('../services/database');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('planning-quotidien')
    .setDescription('Active ou désactive le planning envoyé à minuit')
    .addStringOption((option) =>
      option
        .setName('etat')
        .setDescription('Choisis on pour activer ou off pour désactiver')
        .setRequired(true)
        .addChoices(
          { name: 'on', value: 'on' },
          { name: 'off', value: 'off' }
        )
    ),

  async execute(interaction) {
    if (!getCredentials(interaction.user.id)) {
      await interaction.reply({
        content: "Tu n'as pas encore renseigné tes identifiants. Utilise `/login` d'abord.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const enabled = interaction.options.getString('etat') === 'on';
    setDailyPlanningEnabled(interaction.user.id, enabled);
    await interaction.reply({
      content: enabled
        ? '✅ Le planning quotidien à minuit est activé.'
        : '✅ Le planning quotidien à minuit est désactivé.',
      flags: MessageFlags.Ephemeral,
    });
  },
};
