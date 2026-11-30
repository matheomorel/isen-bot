const { testLogin } = require('../services/entAuth');
const {
  saveCredentials,
  getCredentials,
  setChannelId,
  setOriginalNickname,
  updateStudentState,
} = require('../services/database');
const { encrypt } = require('../utils/encryption');
const { ensureStudentChannel, setStudentNickname } = require('../services/studentSpace');
const { MessageFlags } = require('discord.js');
const notesCommand = require('../commands/notes');
const classementNotesCommand = require('../commands/classement-notes');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (interaction.isButton() && interaction.customId.startsWith('classement-notes:')) {
      try {
        await classementNotesCommand.handleButton(interaction);
      } catch (error) {
        console.error(`Erreur de pagination du classement (${interaction.user.id}):`, error?.message || error);
        const payload = {
          content: '❌ Impossible d’afficher cette page de classement. Relance `/classement-notes`.',
          flags: MessageFlags.Ephemeral,
        };
        if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
        else await interaction.reply(payload);
      }
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('classement-notes:')) {
      try {
        await classementNotesCommand.handleSelect(interaction);
      } catch (error) {
        console.error(`Erreur de sélection du classement (${interaction.user.id}):`, error?.message || error);
        const payload = {
          content: '❌ Impossible d’afficher ce classement. Relance `/classement-notes`.',
          flags: MessageFlags.Ephemeral,
        };
        if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
        else await interaction.reply(payload);
      }
      return;
    }

    try {
      if (interaction.isButton() && interaction.customId.startsWith('notes-back-')) {
        await notesCommand.handleBackButton(interaction);
        return;
      }

      if (interaction.isStringSelectMenu()) {
        if (interaction.customId.startsWith('notes-module:')) {
          await notesCommand.handleModuleSelection(interaction);
          return;
        }
        if (interaction.customId.startsWith('notes-subject:')) {
          await notesCommand.handleSubjectSelection(interaction);
          return;
        }
      }
    } catch (error) {
      console.error(`Erreur d’interaction du menu notes (${interaction.user.id}):`, error?.message || error);
      const payload = {
        content: '❌ Impossible d’afficher cette page de notes. Relance `/notes` si le problème persiste.',
        flags: MessageFlags.Ephemeral,
      };
      if (interaction.deferred || interaction.replied) {
        await interaction.followUp(payload);
      } else {
        await interaction.reply(payload);
      }
    }

    // --- Slash commands (/login, /planning, ...) ---
    if (interaction.isChatInputCommand()) {
      const command = interaction.client.commands.get(interaction.commandName);
      if (!command) return;

      try {
        await command.execute(interaction);
      } catch (error) {
        console.error(error);
        const payload = { content: 'Une erreur est survenue.', flags: MessageFlags.Ephemeral };
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp(payload);
        } else {
          await interaction.reply(payload);
        }
      }
      return;
    }

    // --- Soumission du formulaire ouvert par /login ---
    if (interaction.isModalSubmit() && interaction.customId === 'isen-login-modal') {
      try {
      const username = interaction.fields.getTextInputValue('isen-username').trim();
      const password = interaction.fields.getTextInputValue('isen-password');

      // deferReply ephemeral => seule la personne qui a rempli le formulaire voit la suite
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      if (getCredentials(interaction.user.id)) {
        await interaction.editReply('❌ Tu as déjà un compte enregistré. Utilise `/logout` avant de refaire une connexion.');
        return;
      }

      const result = await testLogin(username, password);

      if (result.success) {
        const encryptedPassword = encrypt(password);
        if (!interaction.guild) {
          await interaction.editReply('❌ La connexion doit être effectuée depuis un serveur Discord.');
          return;
        }
        const channel = await ensureStudentChannel(interaction.guild, interaction.user, username);
        const originalNickname = interaction.member.nickname;
        await setStudentNickname(interaction.member, username);
        saveCredentials(interaction.user.id, username, encryptedPassword);
        setChannelId(interaction.user.id, channel.id);
        setOriginalNickname(interaction.user.id, originalNickname);
        updateStudentState(interaction.user.id, { ent_mode: 1 });
        await interaction.editReply(
          `✅ Connexion réussie. Ton espace privé est prêt : <#${channel.id}>`
        );
      } else {
        await interaction.editReply(
          "❌ Connexion échouée. Vérifie ton identifiant/mot de passe et retape `/login`."
        );
      }
      } catch (error) {
        console.error('Erreur pendant la création de l’espace élève :', error);
        const message = '❌ Impossible de créer ton espace élève. Vérifie que le bot dispose des permissions nécessaires.';
        if (interaction.replied || interaction.deferred) {
          await interaction.editReply(message);
        } else {
          await interaction.reply({ content: message, flags: MessageFlags.Ephemeral });
        }
      }
    }
  },
};
