"""Build the published Grade 1–6 starter catalog from reviewed source material."""
import argparse
import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5


ROOT = Path(__file__).resolve().parents[1]
SOURCE = 'LinguaKids grade mission starters · original supplemental practice'
DIFFICULTIES = ('beginner', 'intermediate', 'advanced')
LEARNING_LEVELS = ('beginner', 'developing', 'independent')
SCENES = (0, 2, 5, 8, 10, 13)


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def historical_pathways():
    """Read the stable IDs and private keys from the original catalog migration."""
    seed = (ROOT / 'supabase/migrations/20261025222941_grade_pathways_collection.sql').read_text(encoding='utf-8')
    return json.loads(seed.split('$grade_data$', 2)[1])


def identifier(*parts):
    return str(uuid5(NAMESPACE_URL, '/'.join(map(str, ('linguakids', 'grade-starters-v1', *parts)))))


def new_material(grade, position, unit, kind, body):
    band = (position - 1) // 2
    suffix = {'story': 'Reading', 'game': 'Word game', 'quiz': 'Mission quiz'}[kind]
    return dict(id=identifier(grade, position, kind), kind=kind, grade_level=grade,
                title=f"Grade {grade}: {unit['unit']} · {suffix}", version=1, owner_id=None,
                status='published', learning_level=LEARNING_LEVELS[band], source_label=SOURCE,
                summary=unit['focus'], body=dict(unit_title=unit['unit'], cover_scene=SCENES[position - 1],
                                                mission_difficulty=DIFFICULTIES[band], **body))


def make_quiz(grade, position, unit, pairs):
    questions, answers = [], {}
    checks = list(unit['checks'])
    for pair in pairs[:2]:
        alternatives = [other['fil'] for other in pairs if other != pair][:2]
        checks.append([f"Which Filipino word or phrase matches “{pair['en']}”?",
                       pair['fil'], *alternatives])
    for index, (prompt, correct, *distractors) in enumerate(checks):
        assert len(set([correct, *distractors])) == 3
        question = identifier(grade, position, 'question', index)
        choices = [correct, *distractors]
        rotation = (grade + position + index) % len(choices)
        choices = choices[rotation:] + choices[:rotation]
        options = [dict(id=identifier(question, 'choice', number), text=choice)
                   for number, choice in enumerate(choices)]
        answers[question] = options[choices.index(correct)]['id']
        questions.append(dict(id=question, prompt=prompt, options=options))
    return dict(new_material(grade, position, unit, 'quiz', {'questions': questions}), answer_key=answers)


def build_catalog():
    authored = read_json(ROOT / 'content/missions/grade-starters.json')
    original = {(row['grade_level'], row['body']['unit_title'], row['kind']): row
                for row in historical_pathways()}
    topic_lessons = {(row['grade_level'], row['body']['unit_title']): row
                     for row in read_json(ROOT / 'content/lessons/deped-topic-lessons.json')
                     if row['curriculum']['learning_area'] == 'English'}
    inserted = []
    for grade in range(1, 7):
        assert len(authored[str(grade)]) == 6
        for position, unit in enumerate(authored[str(grade)], 1):
            assert 1 <= len(unit['english']) == len(unit['filipino'])
            if 'pairs' in unit:
                lesson = topic_lessons[grade, unit['unit']]
                pairs = [dict(en=english, fil=filipino) for english, filipino in unit['pairs']]
                game = new_material(grade, position, unit, 'game', {'pairs': pairs})
                quiz = make_quiz(grade, position, unit, pairs)
                inserted.extend((lesson, game, quiz))
            else:
                lesson, game, quiz = (original[grade, unit['unit'], kind] for kind in ('lesson', 'game', 'quiz'))
            pages = [dict(english=english, filipino=filipino, scene=SCENES[position - 1])
                     for english, filipino in zip(unit['english'], unit['filipino'], strict=True)]
            inserted.append(new_material(grade, position, unit, 'story', dict(pages=pages, mission_starter=dict(
                position=position, focus=unit['focus'], lesson_id=lesson['id'], game_id=game['id'], quiz_id=quiz['id'],
                difficulty=DIFFICULTIES[(position - 1) // 2]))))
    return inserted


def meaning_detective_defaults(grades=None):
    assignments = read_json(ROOT / 'content/missions/meaning-detective.json')
    materials = {row['id']: row for row in build_catalog()}
    for grade, positions in assignments.items():
        if grades is not None and int(grade) not in grades:
            continue
        for position, checks in positions.items():
            quiz_id = identifier(grade, position, 'quiz')
            story_id = identifier(grade, position, 'story')
            quiz = materials[quiz_id]
            story = materials[story_id]
            assert quiz['grade_level'] == story['grade_level'] == int(grade)
            questions = quiz['body']['questions']
            skills = {}
            for number, skill in checks.items():
                assert 1 <= int(number) <= 3 and skill in ('detail', 'purpose', 'evidence', 'inference')
                skills[questions[int(number)-1]['id']] = skill
            yield {'quiz_id': quiz_id, 'spec': {'story_id': story_id, 'story_version': story['version'], 'skills': skills}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('migration', type=Path, help='Migration containing the grade starter SQL')
    parser.add_argument('--check', action='store_true', help='Check that the migration matches its authored catalog')
    parser.add_argument('--meaning-detective', action='store_true', help='Build the Meaning Detective quiz metadata')
    parser.add_argument('--grades', nargs='+', type=int, choices=range(1, 7), help='Limit generated Meaning Detective metadata to these grades')
    args = parser.parse_args()
    if args.grades and not args.meaning_detective:
        parser.error('--grades requires --meaning-detective')
    marker = '$meaning_detective_data$' if args.meaning_detective else '$grade_starter_data$'
    before, _, after = args.migration.read_text(encoding='utf-8').split(marker, 2)
    rows = meaning_detective_defaults(args.grades) if args.meaning_detective else build_catalog()
    data = ',\n'.join(json.dumps(row, ensure_ascii=False, separators=(',', ':')) for row in rows)
    updated = f"{before}{marker}\n[\n{data}\n]\n{marker}{after}"
    if args.check:
        if updated != args.migration.read_text(encoding='utf-8'):
            raise SystemExit('The grade starter migration does not match the catalog.')
    else:
        args.migration.write_text(updated, encoding='utf-8')


if __name__ == '__main__':
    main()
