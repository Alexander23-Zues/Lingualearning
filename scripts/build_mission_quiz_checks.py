"""Sync authored application questions to the demo catalog and hosted migration."""

import argparse
import json

from build_grade_starters import ROOT, build_catalog, historical_pathways, read_json


PREVIEW = ROOT / 'apps/linguakids_web/src/preview-curriculum.json'
MIGRATION = ROOT / 'supabase/migrations/20261201170000_mission_application_checks.sql'
MARKER = '$mission_quiz_checks$'


def revised_questions(quiz, checks):
    original = quiz['body']['questions']
    assert 0 < len(checks) <= len(original), quiz['title']
    result = []
    for index, question in enumerate(original):
        change = checks[index] if index < len(checks) else None
        if change is None:
            result.append(question)
            continue

        en = change['en'] if isinstance(change, dict) else change
        fil = change.get('fil') if isinstance(change, dict) else None
        prompt, correct, *wrong = en
        choices = question['options']
        assert len(choices) == len(en) - 1 and len(set(en[1:])) == len(choices), (quiz['title'], index + 1)
        if fil:
            assert len(fil) == len(en)
        correct_id = quiz['answer_key'][question['id']]
        by_correctness = iter(enumerate(wrong, 2))
        options = []
        for choice in choices:
            choice_id = choice['id']
            choice_index, text = (1, correct) if choice_id == correct_id else next(by_correctness)
            option = {'id': choice_id, 'text': text}
            if fil:
                option['text_fil'] = fil[choice_index]
            options.append(option)
        revised = {'id': question['id'], 'prompt': prompt, 'options': options}
        if fil:
            revised['prompt_fil'] = fil[0]
        result.append(revised)

    prompts = [question['prompt'] for question in result]
    assert len(set(prompts)) == len(prompts), quiz['title']
    assert not any(prompt.startswith('Which Filipino word or phrase') for prompt in prompts), quiz['title']
    return result


def synchronize(check):
    checks = read_json(ROOT / 'content/missions/quiz-application-checks.json')
    baseline = {(q['grade_level'], q['body']['unit_title']): q
                for q in historical_pathways() + build_catalog() if q['kind'] == 'quiz'}
    preview = read_json(PREVIEW)
    by_id = {material['id']: material for material in preview['materials']}
    payload = []
    seen = set()
    for grade, stages in preview['stages'].items():
        for stage in stages:
            unit = stage['title']
            template = baseline[int(grade), unit]
            material = by_id[next(step['material_id'] for step in stage['steps'] if step['kind'] == 'quiz')]
            assert template['id'] == material['id'], unit
            questions = revised_questions(template, checks[unit])
            payload.append({'material_id': template['id'], 'version': template['version'],
                            'questions': questions, 'answers': template['answer_key']})
            material['body']['questions'] = [
                dict(question, correct_option_id=template['answer_key'][question['id']])
                for question in questions
            ]
            material['body']['quiz_application_revision'] = 1
            seen.add(unit)
    assert seen == checks.keys(), checks.keys() - seen

    before, _, after = MIGRATION.read_text(encoding='utf-8').split(MARKER, 2)
    rows = ',\n'.join(json.dumps(row, ensure_ascii=False, separators=(',', ':')) for row in payload)
    generated = {
        MIGRATION: f'{before}{MARKER}\n[\n{rows}\n]\n{MARKER}{after}',
        PREVIEW: json.dumps(preview) + '\n',
    }
    for path, content in generated.items():
        if check:
            if path.read_text(encoding='utf-8') != content:
                raise SystemExit(f'{path.name} does not match the authored questions.')
        else:
            path.write_text(content, encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    synchronize(parser.parse_args().check)
