const { EmbedBuilder } = require('discord.js');

function formatNote(note) {
  const grade = note.grade ?? '—';
  const maxGrade = note.max_grade ?? '—';
  const date = note.date && note.date !== 'Date inconnue' ? ` · ${note.date}` : '';
  return `• **${note.assessment || 'Évaluation'}** : ${grade} / ${maxGrade}${date}`;
}

function buildNotesEmbed(notes, title = 'Notes par matière') {
  const embed = new EmbedBuilder()
    .setTitle(`📚 ${title}`)
    .setColor(0x5865f2);

  if (!notes.length) {
    embed.setDescription('Aucune note disponible pour le moment.');
    return embed;
  }

  const bySubject = new Map();
  for (const note of notes) {
    const subject = note.subject || 'Matière inconnue';
    const subjectNotes = bySubject.get(subject) || [];
    subjectNotes.push(note);
    bySubject.set(subject, subjectNotes);
  }

  const subjects = [...bySubject.entries()];
  let remainingCharacters = 5400;
  let displayedSubjects = 0;
  for (const [subject, subjectNotes] of subjects.slice(0, 25)) {
    const name = subject.slice(0, 256);
    const valueLimit = Math.min(1024, remainingCharacters - name.length);
    if (valueLimit < 32) break;

    const lines = subjectNotes.map(formatNote);
    let value = '';
    let displayedCount = 0;

    for (const line of lines) {
      const nextValue = value ? `${value}\n${line}` : line;
      if (nextValue.length > valueLimit) break;
      value = nextValue;
      displayedCount += 1;
    }

    const omitted = subjectNotes.length - displayedCount;
    if (omitted > 0) {
      const suffix = `\n… +${omitted}`;
      value = `${value.slice(0, Math.max(0, valueLimit - suffix.length))}${suffix}`;
    }

    embed.addFields({
      name,
      value: value || 'Notes trop longues à afficher.',
    });
    remainingCharacters -= name.length + value.length;
    displayedSubjects += 1;
  }

  if (displayedSubjects < subjects.length) {
    embed.setFooter({ text: `${subjects.length - displayedSubjects} matière(s) non affichée(s)` });
  }

  return embed;
}

module.exports = { buildNotesEmbed };
