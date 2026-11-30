function normalizeScore(grade) {
  if (!Number.isFinite(grade?.grade) || !Number.isFinite(grade?.max_grade) || grade.max_grade <= 0) {
    return null;
  }
  return (grade.grade / grade.max_grade) * 20;
}

function getAssessmentOptions(students) {
  const counts = new Map();
  for (const student of students) {
    for (const grade of student.grades) {
      if (!grade.assessment) continue;
      counts.set(grade.assessment, (counts.get(grade.assessment) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([assessment, count]) => ({ assessment, count }))
    .sort((a, b) => a.assessment.localeCompare(b.assessment, 'fr'));
}

function getGradeRanking(students, assessment = null) {
  return students
    .map((student) => {
      const grades = student.grades.filter((grade) =>
        (!assessment || grade.assessment === assessment) &&
        normalizeScore(grade) !== null
      );
      if (!grades.length) return null;

      const scores = grades.map((grade) => normalizeScore(grade));
      const scoreOutOf20 = scores.reduce((sum, score) => sum + score, 0) / scores.length;
      const singleGrade = grades.length === 1 ? grades[0] : null;

      return {
        ...student,
        scoreOutOf20,
        gradeText: singleGrade
          ? `${formatNumber(singleGrade.grade)} / ${formatNumber(singleGrade.max_grade)}`
          : `${formatNumber(scoreOutOf20)} / 20`,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.scoreOutOf20 - a.scoreOutOf20 || a.displayName.localeCompare(b.displayName, 'fr'));
}

function formatNumber(value) {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value);
}

function formatIsenName(username = '') {
  return String(username)
    .split(/[._\s]+/)
    .filter(Boolean)
    .map((part) => part.split('-').map((segment) =>
      segment ? `${segment[0].toLocaleUpperCase('fr-FR')}${segment.slice(1).toLocaleLowerCase('fr-FR')}` : ''
    ).join('-'))
    .join(' ') || 'Élève';
}

module.exports = {
  formatIsenName,
  getAssessmentOptions,
  getGradeRanking,
  normalizeScore,
};
