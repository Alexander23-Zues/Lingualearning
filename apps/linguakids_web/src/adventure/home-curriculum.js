import units from './home-curriculum.json';

export function homeCurriculum(grade) {
  const materials = [];
  const stages = units.filter(unit => unit.grade === grade).map((unit, index) => {
    const {id, title, focus, lesson, story, pairs, questions} = unit;
    const stageId = `home-${grade}-${id}`;
    const difficulty = ['beginner', 'intermediate', 'advanced'][index];
    const quiz = questions.map(([prompt, ...choices], i) => ({
      id: `q${i + 1}`,
      prompt,
      options: choices.map((_, choice) => {
        const position = (choice + i + index) % choices.length;
        return {id: `a${position + 1}`, text: choices[position]};
      }),
      correct_option_id: 'a1',
    }));
    const steps = [
      ['lesson', 'read', 'Explore', {english: lesson[0], filipino: lesson[1]}],
      ['story', 'read', 'Read', {pages: story.map(([english, filipino]) => ({english, filipino}))}],
      ['game', 'word-builder', 'Word Garden', {pairs: pairs.map(([en, fil]) => ({en, fil}))}],
      ['game', 'matching', 'Match'],
      ['quiz', 'read', 'Quiz', {questions: quiz, meaning_detective: {
        story_id: `${stageId}-story`, story_version: 1,
        skills: grade <= 2 ? {q1: 'detail', q2: 'detail'} : {q1: 'inference', q2: 'evidence'},
      }}],
    ].map(([kind, mode, label, body]) => {
      const materialId = `${stageId}-${kind}`;
      if (body) materials.push({
        id: materialId, kind, title: `${title} · ${label}`, grade_level: grade,
        version: 1, status: 'classroom', learning_level: 'beginner', body,
      });
      return {
        id: `${materialId}:1:${mode}`, material_id: materialId, material_version: 1,
        title: materials.at(-1).title, kind, ...(kind === 'game' ? {mode} : {}),
      };
    });
    return {id: stageId, title, subtitle: focus, difficulty, steps};
  });
  return {revision: 1, quiz_pass_percent: 80, stages, materials};
}
