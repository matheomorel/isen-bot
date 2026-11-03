const { SlashCommandBuilder } = require('discord.js');
const noteCommand = require('./note');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('notes')
    .setDescription('Affiche tes notes classées par matière'),
  execute: noteCommand.execute,
};
