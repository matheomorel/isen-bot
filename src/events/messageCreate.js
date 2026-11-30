const COMMAND = '!confettis';
const CONFETTI = '🎉';
const RECENT_MESSAGE_COUNT = 10;

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    if (
      message.author.bot ||
      message.content.trim().toLowerCase() !== COMMAND ||
      !message.guild
    ) {
      return;
    }

    try {
      const fetched = await message.channel.messages.fetch({ limit: RECENT_MESSAGE_COUNT + 1 });
      const messages = Array.from(fetched.values())
        .filter((entry) => entry.id !== message.id)
        .sort((a, b) => b.createdTimestamp - a.createdTimestamp)
        .slice(0, RECENT_MESSAGE_COUNT);

      for (const recentMessage of messages) {
        try {
          await recentMessage.react(CONFETTI);
        } catch (error) {
          console.error(`Impossible d’ajouter le confetti au message ${recentMessage.id}:`, error.message);
        }
      }
    } catch (error) {
      console.error(`Impossible de récupérer les derniers messages pour !confettis:`, error.message);
    }

    try {
      await message.author.send(CONFETTI);
    } catch (error) {
      console.error(`Impossible d’envoyer le DM confetti à ${message.author.id}:`, error.message);
    }
  },
};
