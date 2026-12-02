const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
} = require('discord.js');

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

function buildSubjectNotesEmbed(notes, subject, averages = [], sourceLabel = '') {
  const embed = buildNotesEmbed(notes, sourceLabel ? `${sourceLabel} — ${subject}` : subject);
  const subjectAverages = averages.filter((average) => average.subject === subject);
  if (!subjectAverages.length) return embed;

  const lines = subjectAverages.map((average) => {
    const label = [average.label || `Total de ${average.category}`, average.assessment]
      .filter(Boolean)
      .join(' · ');
    const classBounds = [
      Number.isFinite(average.class_min)
        ? `Min. ${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(average.class_min)} / 20`
        : null,
      Number.isFinite(average.class_max)
        ? `Max. ${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(average.class_max)} / 20`
        : null,
    ].filter(Boolean).join(' · ');
    if (average.grade === null || average.grade === undefined) {
      return `• **${label}** : —${classBounds ? ` · ${classBounds}` : ''}`;
    }

    const grade = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(average.grade);
    const maxGrade = average.max_grade === null || average.max_grade === undefined
      ? ''
      : ` / ${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(average.max_grade)}`;
    const percentage = average.max_grade
      ? ` (${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format((average.grade / average.max_grade) * 100)} %)`
      : '';
    return `• **${label}** : ${grade}${maxGrade}${percentage}${classBounds ? ` · ${classBounds}` : ''}`;
  });
  embed.addFields({
    name: 'Moyennes de classe',
    value: lines.join('\n').slice(0, 1024),
  });
  return embed;
}

function getWeightedModuleAverage(module, averages = [], grades = []) {
  const moduleAverages = averages.filter((average) => average.module === module.name);
  const gradedSubjects = module.subjects
    .map((subject) => {
      const subjectAverages = moduleAverages.filter((average) => average.subject === subject.name);
      const subjectGrades = grades.filter((grade) => grade.subject === subject.name);
      const classAverage = subjectAverages.find((average) =>
        average.label?.trim().toLowerCase() === 'moyenne de classe' &&
        Number.isFinite(average.grade) &&
        Number.isFinite(average.max_grade) &&
        average.max_grade > 0
      );
      const validGrades = subjectGrades.filter((grade) =>
        Number.isFinite(grade.grade) &&
        Number.isFinite(grade.max_grade) &&
        grade.max_grade > 0 &&
        grade.grade >= 0 &&
        grade.grade <= grade.max_grade
      );
      const isEstimated = !classAverage && validGrades.length > 0;
      const normalizedMarks = classAverage
        ? [{ grade: classAverage.grade, max_grade: classAverage.max_grade }]
        : validGrades;
      const average = normalizedMarks.length
        ? {
          grade: normalizedMarks.reduce(
            (sum, item) => sum + (item.grade / item.max_grade) * 20,
            0
          ) / normalizedMarks.length,
          max_grade: 20,
        }
        : null;

      return {
        subject,
        average,
        isEstimated,
        coefficient: Number(subject.coefficient),
      };
    })
    .filter(({ average, coefficient }) =>
      average && Number.isFinite(coefficient) && coefficient > 0
    );
  const totalCoefficient = gradedSubjects.reduce((sum, item) => sum + item.coefficient, 0);
  const weightedOutOf20 = totalCoefficient
    ? gradedSubjects.reduce(
      (sum, item) => sum + (item.average.grade / item.average.max_grade) * 20 * item.coefficient,
      0
    ) / totalCoefficient
    : null;

  return {
    grade: weightedOutOf20,
    subjectCount: gradedSubjects.length,
    totalCoefficient,
    estimatedSubjectCount: gradedSubjects.filter((item) => item.isEstimated).length,
  };
}

function formatAverage(grade) {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(grade)} / 20`;
}

function buildNotesHomeEmbed(modules, averages = [], grades = [], sourceLabel = 'ENT') {
  const moduleResults = modules.map((module) => ({
    module,
    ...getWeightedModuleAverage(module, averages, grades),
  }));
  const availableModules = moduleResults.filter((item) => item.grade !== null);
  const totalCoefficient = availableModules.reduce((sum, item) => sum + item.totalCoefficient, 0);
  const overallAverage = totalCoefficient
    ? availableModules.reduce((sum, item) => sum + item.grade * item.totalCoefficient, 0) / totalCoefficient
    : null;
  const estimatedModuleCount = availableModules.filter((item) => item.estimatedSubjectCount > 0).length;

  const embed = new EmbedBuilder()
    .setTitle(`📚 Tes notes — ${sourceLabel}`)
    .setColor(0x5865f2)
    .setDescription(
      `Sélectionne un module pour consulter ses matières et leurs notes.${estimatedModuleCount
        ? '\nLes moyennes marquées « estimée » utilisent les moyennes de classe disponibles puis les évaluations notées.'
        : ''}`
    );

  embed.addFields(
    {
      name: 'Moyenne générale',
      value: overallAverage === null
        ? 'Aucune moyenne disponible.'
        : `${estimatedModuleCount ? 'Estimée · ' : ''}${formatAverage(overallAverage)}`,
      inline: false,
    },
    ...moduleResults.map(({ module, grade, subjectCount, estimatedSubjectCount }) => ({
      name: module.name,
      value: grade === null
        ? 'Moyenne indisponible : aucune moyenne de classe ni évaluation exploitable.'
        : `${estimatedSubjectCount ? 'Estimée · ' : ''}${formatAverage(grade)} · ${subjectCount} matière(s) prise(s) en compte`,
      inline: true,
    }))
  );
  return embed;
}

function buildModuleNotesEmbed(module, averages = [], grades = []) {
  const { grade, subjectCount, estimatedSubjectCount } =
    getWeightedModuleAverage(module, averages, grades);
  const embed = new EmbedBuilder()
    .setTitle(`📚 ${module.name}`)
    .setColor(0x5865f2)
    .setDescription('Sélectionne une matière pour afficher ses notes.');
  if (grade !== null) {
    embed.addFields({
      name: estimatedSubjectCount
        ? 'Moyenne pondérée estimée du module'
        : 'Moyenne pondérée du module',
      value: `${formatAverage(grade)} · ${subjectCount} matière(s) avec note et coefficient`,
    });
  } else {
    embed.addFields({
      name: 'Moyenne du module indisponible',
      value: 'Vérifie la présence de notes ou de moyennes de classe pour les matières de ce module.',
    });
  }
  return embed;
}

function buildNotesBackButton(customId, label) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(customId)
        .setLabel(label)
        .setStyle(ButtonStyle.Secondary)
    ),
  ];
}

function buildNotesModuleMenu(modules, ownerId, sessionId) {
  if (!modules.length) return [];

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`notes-module:${ownerId}:${sessionId}`)
    .setPlaceholder('Sélectionne un module')
    .addOptions(modules.slice(0, 25).map((module, index) => ({
      label: module.name.slice(0, 100),
      description: `${module.subjects.length} matière(s)`.slice(0, 100),
      value: String(index),
    })));

  return [new ActionRowBuilder().addComponents(menu)];
}

function buildNotesSubjectMenu(subjects, ownerId, sessionId, moduleIndex) {
  if (!subjects.length) return [];

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`notes-subject:${ownerId}:${sessionId}:${moduleIndex}`)
    .setPlaceholder('Sélectionne une matière')
    .addOptions(subjects.slice(0, 25).map((subject) => ({
      label: subject.name.slice(0, 100),
      description: subject.coefficient === null || subject.coefficient === undefined
        ? 'Coefficient à renseigner'
        : `Coefficient : ${subject.coefficient}`,
      value: subject.name.slice(0, 100),
    })));

  return [new ActionRowBuilder().addComponents(menu)];
}

module.exports = {
  buildNotesEmbed,
  buildNotesHomeEmbed,
  buildModuleNotesEmbed,
  buildSubjectNotesEmbed,
  buildNotesModuleMenu,
  buildNotesSubjectMenu,
  buildNotesBackButton,
};
