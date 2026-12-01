"""Guided learning rules for the prepared, loopback-only SQLite collection app.

Cloud scoring is authoritative. A cloud quiz without a local marking key stays
pending; this engine never turns an unverified answer into a passing score.
"""
from copy import deepcopy
from collections import defaultdict
from itertools import zip_longest
import re
import unicodedata
from mission_placement import mission_difficulty,DIFFICULTIES

TITLES = ['Arko ng Simula','Gubat ng Salita','Lawa ng Pagsubok','Bundok ng Karunungan','Karagatan ng Kuwento']
SUBTITLES = ['Unang tuklas','Mga bagong salita','Subok at pagsasanay','Tuloy sa pagkatuto','Kuwento ng tagumpay']
ORDER = {'lesson':0,'dictionary':1,'vocabulary':1,'game':2,'story':3,'quiz':4}


def mission_game_pairs(pairs, steps, step):
    if len(pairs) < 2 or not step or not steps or len({pair['en'] for pair in pairs}) != len(pairs):
        return pairs
    mode = step.get('mode')
    other_mode = {'word-builder': 'matching', 'matching': 'word-builder'}.get(mode)
    if not other_mode or not any(
        item['kind'] == 'game' and item.get('mode') == other_mode
        and item['material_id'] == step['material_id']
        and item['material_version'] == step['material_version']
        for item in steps
    ):
        return pairs
    boundary = (len(pairs) + 1) // 2
    return pairs[:boundary] if mode == 'word-builder' else pairs[boundary:]

def mix_starter_steps(steps):
    """Alternate task formats while preserving order within each format."""
    lanes = [[], [], [], []]
    quizzes = []
    for step in steps:
        kind = step['kind']
        if kind == 'quiz':
            quizzes.append(step)
        elif kind == 'story':
            lanes[2].append(step)
        elif kind == 'game':
            lanes[3 if step.get('mode') == 'word-builder' else 1].append(step)
        else:
            lanes[0].append(step)
    return [step for group in zip_longest(*lanes) for step in group if step is not None] + quizzes


def normalize_reading_word(text):
    return unicodedata.normalize('NFKC', text).replace('’', "'").lower()

def reading_parts(text):
    result=[];words=[];length=0
    for word in str(text or '').split():
        if words and (len(words)>=8 or length+1+len(word)>72):
            result.append(' '.join(words));words=[];length=0
        length+=(1 if words else 0)+len(word);words.append(word)
    if words:result.append(' '.join(words))
    return result


def english_story_pages(body):
    pages = body.get('pages', [body])
    if isinstance(pages, list) and pages and all(
        isinstance(page, dict) and isinstance(page.get('english'), str) and page['english'].strip() for page in pages
    ):
        return pages
    return []


class Adventure:
    def __init__(self,state,profile,require):
        self.state=state;self.profile=profile;self.require=require
        self.data=state.setdefault('adventure',{'paths':{},'progress':{},'checks':{}})

    def materials(self,grade):
        return [m for m in self.state['materials'] if int(m['grade_level'])==int(grade)
                and (m['status']=='published' or m['status']=='classroom' and m.get('owner_id')==self.profile['id'])
                and (m['kind'] != 'story' or english_story_pages(m.get('body', {})))]

    def normalize(self,m,mode=None):
        mode=(mode or 'matching') if m['kind']=='game' else 'read'
        return {'id':f"{m['id']}:{m['version']}:{mode}",'material_id':m['id'],'material_version':m['version'],'title':m['title'],'kind':m['kind'],**({'mode':mode} if m['kind']=='game' else {})}

    def material_steps(self, material):
        kind = material['kind']
        pairs = material.get('body', {}).get('pairs', [])
        if kind != 'game':
            return [self.normalize(material)]
        modes = ['matching']
        if pairs and all(2 <= sum(char.isalpha() for char in pair['en']) <= 16 for pair in pairs):
            modes.append('word-builder')
        return [self.normalize(material, mode) for mode in modes]

    def grade_starter(self, grade, *, legacy=False, mixed=True):
        available = {material['id']: material for material in self.materials(grade)}
        units = []
        for story in available.values():
            starter = story.get('body', {}).get('mission_starter')
            if (story['kind'] != 'story' or story.get('owner_id') or not isinstance(starter, dict)
                    or story.get('source_label') != 'LinguaKids grade mission starters · original supplemental practice'):
                continue
            lesson, game, quiz = (available.get(starter.get(f'{kind}_id')) for kind in ('lesson', 'game', 'quiz'))
            if [item['kind'] if item else None for item in (lesson, game, quiz)] != ['lesson', 'game', 'quiz']:
                continue
            units.append((starter, [lesson, game, story, quiz]))
        units.sort(key=lambda entry: entry[0]['position'])
        if [entry[0]['position'] for entry in units] != list(range(1, 7)):
            return []

        if legacy:
            # Reconstruct the old default exactly before treating a stored path as generated.
            represented = {item['id'] for _, items in units for item in items}
            extras = defaultdict(list)
            for material in available.values():
                if material['id'] not in represented:
                    extras[material['kind']].append(material)
            for kind, materials in extras.items():
                materials.sort(key=lambda item: (
                    sum(len(page['english']) for page in english_story_pages(item['body'])) if kind == 'story' else 0,
                    item.get('quiz_number') or float('inf'), item['title'], item['id'],
                ))
                for ordinal, material in enumerate(materials):
                    index = 2 + ordinal % 4 if kind == 'story' else ordinal % 6
                    units[index][1].append(material)

        stages = []
        for starter, items in units:
            lesson, game, story, quiz = items[:4]
            if legacy:
                ordered = sorted(enumerate(items), key=lambda pair: (
                    ORDER[pair[1]['kind']], pair[0] >= 4, pair[1]['title'], pair[1]['id'],
                ))
                steps = [step for _, item in ordered for step in self.material_steps(item)]
                if mixed:
                    steps = mix_starter_steps(steps)
            else:
                games = sorted(self.material_steps(game), key=lambda step: step['mode'] != 'word-builder')
                steps = [self.normalize(lesson), self.normalize(story), *games, self.normalize(quiz)]
            stages.append({'id': f"stage-{starter['position']}", 'title': story['body']['unit_title'],
                           'subtitle': starter['focus'], 'difficulty': starter['difficulty'],
                           'steps': steps})
        return stages

    def has_started(self,child_id):
        return bool(self.data.get('started',{}).get(child_id)) or any(a['child_id']==child_id and a.get('adventure_step_id') for a in self.state['attempts'])

    def path(self,grade):
        self.require(int(grade) in self.profile['grade_levels'],'This account can use only its assigned grade.',403)
        key=str(grade)
        stored = self.data['paths'].get(key)
        if stored is None or (stored['revision'] == 1 and not stored['stages']):
            stages = self.grade_starter(grade)
            if stages:
                self.data['paths'][key] = {'revision': 1, 'stages': stages, 'quiz_pass_percent': 80}
                return self.data['paths'][key]
        if stored and stored['revision'] == 1 and stored['stages']:
            def has_evidence(child):
                child_id = child['id']
                return self.has_started(child_id) or any(
                    self.data.get(bucket, {}).get(child_id)
                    for bucket in ('progress', 'checks', 'mission_awards', 'word_checks')
                )

            if not any(int(child['grade_level']) == int(grade) and has_evidence(child) for child in self.state['children']):
                starter = self.grade_starter(grade)
                if starter and starter != stored['stages'] and stored['stages'] in (
                    self.grade_starter(grade, legacy=True),
                    self.grade_starter(grade, legacy=True, mixed=False),
                ):
                    self.data['paths'][key] = {**stored, 'revision': 2, 'stages': starter}
        if stored is None:
            grouped={kind:[] for kind in ORDER}
            for m in sorted(self.materials(grade),key=lambda m:(m.get('quiz_number') or 999999,m['title'],m['id'])):grouped[m['kind']].append(m)
            count=min([5]+[len(grouped[k]) for k in ['lesson','game','story','quiz']])
            stages=[{'id':f'stage-{i+1}','title':TITLES[i],'subtitle':SUBTITLES[i],'steps':[]} for i in range(count)]
            if count:
                for kind in sorted(ORDER,key=ORDER.get):
                    for index,m in enumerate(grouped[kind]):
                        pairs=m.get('body',{}).get('pairs',[])
                        builder=kind=='game' and bool(pairs) and all(2<=sum(c.isalpha() for c in p['en'])<=16 for p in pairs)
                        for mode in ['word-builder','matching'] if builder else [None]:stages[index%count]['steps'].append(self.normalize(m,mode))
            self.data['paths'][key]={'revision':1,'stages':stages,'quiz_pass_percent':80}
        return self.data['paths'][key]

    def progress(self,child):
        path=self.path(child['grade_level']);stages=deepcopy(path['stages']);first=None;blocked=False
        started=self.has_started(child['id'])
        tutorial_complete=self.data.get('tutorials',{}).get(child['id'],False)
        preserve_placement=started and (not tutorial_complete or self.data.get('tutorial_legacy_starts',{}).get(child['id'],False))
        placement=self.data.get('placements',{}).get(child['id']) if preserve_placement else None
        stage_ids=[stage['id'] for stage in stages]
        selected=placement['selected_stage_id'] if placement else None
        chosen=stage_ids.index(selected) if selected in stage_ids else 0
        tutorial_status='complete' if tutorial_complete else 'optional' if started else 'required'
        records=self.data['progress'].setdefault(child['id'],{})
        checks=self.data['checks'].get(child['id'],{})
        for index,stage in enumerate(stages):
            stage['difficulty']=stage.get('difficulty',mission_difficulty(index,len(stages)))
            if index<chosen:
                stage.update(status='not-assigned',completed=0,total=0)
                for step in stage['steps']:step.update(status='not-assigned',score=None)
                continue
            was_blocked=blocked;done=0
            for step in stage['steps']:
                record=records.get(step['id'],{})
                # Recovery after an interrupted disk write uses only an attempt tagged by the server.
                attempts=[a for a in self.state['attempts'] if a['child_id']==child['id'] and a.get('adventure_step_id')==step['id']]
                last=attempts[-1] if attempts else None
                passed=record.get('passed',False) or any(a.get('correct_count') is not None and (step['kind']!='quiz' or a['correct_count']*100>=a['total_count']*80) for a in attempts)
                parts=checks.get(step['id'],{})
                material=next((m for m in self.materials(child['grade_level']) if m['id']==step['material_id']),{})
                pages=material.get('body',{}).get('pages') or [material.get('body',{})]
                total=sum(len(reading_parts(p.get('english'))) for p in pages) if step['kind']=='story' else 0
                confirmed=sum(bool(c.get('passed')) for c in parts.values())
                status=record.get('status','current')
                if status=='needs_review':
                    status='current'
                if last and last.get('assessment_type')=='pending_online_scoring':status='pending_online_scoring'
                step.update(status='completed' if passed else 'locked' if blocked else status,
                            score={'correct':last['correct_count'],'total':last['total_count']} if last and last.get('correct_count') is not None else None,
                            reading_checked=confirmed,reading_total=total,teacher_approved=bool(record.get('teacher_approved')))
                if passed:done+=1
                elif not blocked:first=step['id'];blocked=True
            stage.update(completed=done,total=len(stage['steps']),status='completed' if done and done==len(stage['steps']) else 'locked' if was_blocked else 'active')
        return {'revision':path['revision'],'stages':stages,'current_step_id':first,'quiz_pass_percent':80,
                'tutorial_status':tutorial_status,'legacy_start_preserved':chosen>0,'placement':None}

    def complete_tutorial(self,child):
        if not self.data.setdefault('tutorials',{}).get(child['id'],False):
            self.data['tutorials'][child['id']]=True
            if self.has_started(child['id']):
                self.data.setdefault('tutorial_legacy_starts',{})[child['id']]=True
        return self.progress(child)

    def current(self,child,step_id,revision=None):
        state=self.progress(child)
        self.require(state['tutorial_status']!='required','Finish the tutorial before starting a classroom activity.',403)
        self.require(revision is None or int(revision)==state['revision'],'Your teacher updated the adventure. Reopen the map.',409)
        self.require(state['current_step_id']==step_id,'Finish the current adventure activity first.',403)
        return next(s for stage in state['stages'] for s in stage['steps'] if s['id']==step_id)

    def validate_completion(self, child, step, answers):
        self.require(step['status'] != 'pending_online_scoring',
                     'Answers are saved. Transfer online for verified scoring before continuing.', 409)
        if step['kind'] == 'story':
            material = next((row for row in self.materials(child['grade_level'])
                             if row['id'] == step['material_id'] and row['version'] == step['material_version']), None)
            self.require(material, 'This story version changed. Ask your teacher to update the adventure.', 409)
            pages = material['body'].get('pages') or [material['body']]
            visited = answers.get('_visited_pages') if isinstance(answers, dict) else None
            complete = (isinstance(visited, list) and len(visited) == len(pages)
                        and all(type(page) is int for page in visited)
                        and set(visited) == set(range(len(pages))))
            self.require(complete, 'Visit every story page before finishing.', 409)

    def record_result(self,child,step,result):
        passed=result.get('correct_count') is not None and (step['kind']!='quiz' or result['correct_count']*100>=result['total_count']*80)
        row=self.data['progress'].setdefault(child['id'],{}).setdefault(step['id'],{})
        row.update(passed=row.get('passed',False) or passed,status='completed' if passed else 'pending_online_scoring' if result.get('correct_count') is None else 'current',last_attempt_id=result['id'])
        from mission_rewards import sync_awards
        sync_awards(self,child)
        return {**result,'adventure_passed':passed,'adventure':self.progress(child)}

    def reading_context(self,child,step_id,page,part):
        step=self.current(child,step_id)
        self.require(step['kind']=='story' and page>=0 and part>=0,'Choose the current story reading part.',403)
        material=next((m for m in self.materials(child['grade_level']) if m['id']==step['material_id'] and m['version']==step['material_version']),None)
        self.require(material,'This story version changed. Ask your teacher to update the adventure.',409)
        pages=material['body'].get('pages') or [material['body']]
        parts=reading_parts(pages[page].get('english')) if page<len(pages) else []
        self.require(part<len(parts),'This story part is unavailable.',409)
        return parts[part]

    def record_reading(self,child,step_id,page,part,result):
        self.reading_context(child,step_id,page,part)
        if result.get('speech_detected') is False or result.get('recognition_status')=='no_speech':return {'recorded':False,'reason':'no_speech'}
        if result.get('recognition_status')!='recognized':return {'recorded':False,'reason':'unclear'}
        expected=int(result.get('expected_word_count') or 0);matched=len(result.get('matched_words',[]))
        self.require(expected>0,'The reading service did not return usable word counts.',503)
        passed=result.get('recognition_status')=='recognized' and matched==expected and len(result.get('extra_words',[]))<=max(1,expected//4)
        checks=self.data['checks'].setdefault(child['id'],{}).setdefault(step_id,{})
        key=f'{page}:{part}';old=checks.get(key,{})
        checks[key]={'passed':old.get('passed',False) or passed,'matched_count':max(matched,old.get('matched_count',0)),'expected_count':expected,'recognition_status':result.get('recognition_status')}
        record=self.data['progress'].setdefault(child['id'],{}).setdefault(step_id,{})
        if not record.get('passed'):record['status']='current'
        self.observe_words(child['id'], result, expected)
        return {'recorded':True,'part_passed':passed,'adventure':self.progress(child)}

    def observe_words(self, child_id, result, expected):
        words = result.get('word_results')
        if result.get('recognition_status') != 'recognized' or not isinstance(words, list) or not 1 <= len(words) == expected <= 300:
            return
        flags = {}
        for item in words:
            if not isinstance(item, dict) or not isinstance(item.get('word'), str) or type(item.get('correct')) is not bool:
                continue
            word = normalize_reading_word(item['word'])
            if 1 <= len(word) <= 80 and any(char.isalpha() for char in word) and re.fullmatch(r"[^\W_]+(?:'[^\W_]+)*", word):
                flags[word] = flags.get(word, False) or not item['correct']
        if flags:
            latest = self.data.setdefault('word_checks', {}).setdefault(child_id, {})
            for word, flagged in flags.items():
                previous = latest.get(word, {})
                confirmed = previous.get('confirmed', False)
                latest[word] = {'flagged': flagged or confirmed, 'confirmed': confirmed,
                                'revision': previous.get('revision', 0) + 1}

    def reading_word_report(self, grade, search='', offset=0, confirmed_only=False):
        self.require(self.profile.get('role') == 'educator' and self.profile.get('status') == 'active'
                     and grade in self.profile['grade_levels'], 'Choose a grade in your own classroom.', 403)
        self.require(isinstance(search, str) and type(offset) is int and offset >= 0 and type(confirmed_only) is bool,
                     'Invalid word report filter.', 422)
        search = normalize_reading_word(search.strip()[:80])
        totals, students = defaultdict(int), defaultdict(list)
        class_checks = self.data.get('word_checks', {})
        for child in self.state['children']:
            if not child.get('active') or child.get('adult_id') != self.profile['id'] or child['grade_level'] != grade:
                continue
            for word, check in class_checks.get(child['id'], {}).items():
                if search not in word:
                    continue
                totals[word] += 1
                if check['flagged'] and (not confirmed_only or check['confirmed']):
                    students[word].append({'id': child['id'], 'nickname': child['nickname'],
                                          'confirmed': check['confirmed'], 'revision': check['revision']})
        matching = sorted(students, key=lambda word: (-len(students[word]), word))
        rows = [{'word': word, 'tested': totals[word], 'affected': len(students[word]),
                 'percentage': round(100 * len(students[word]) / totals[word], 1),
                 'students': sorted(students[word], key=lambda row: (row['nickname'], row['id']))}
                for word in matching[offset:offset + 20]]
        return {'total': len(matching), 'rows': rows}

    def review_reading_word(self, child_id, word, revision, observed_issue):
        child = next((row for row in self.state['children'] if row['id'] == child_id and row.get('active')
                      and row.get('adult_id') == self.profile['id'] and row['grade_level'] in self.profile['grade_levels']), None)
        self.require(type(observed_issue) is bool and isinstance(word, str), 'Select an observed reading result.', 422)
        check = self.data.get('word_checks', {}).get(child_id, {}).get(word)
        self.require(self.profile.get('role') == 'educator' and self.profile.get('status') == 'active'
                     and child and check and check['flagged'] and check['revision'] == revision,
                     'This reading check changed or is unavailable. Refresh the report.', 403)
        check.update(flagged=observed_issue, confirmed=observed_issue, revision=revision+1)

    def teacher_progress(self,grade):
        self.path(grade)
        from mission_rewards import class_rewards,reward_summary
        boards={demo:class_rewards(self,grade,demo) for demo in (False,True)}
        return [{'child_id':c['id'],'nickname':c['nickname'],'adventure':self.progress(c),'rewards':reward_summary(self,c,boards[bool(c.get('is_demo'))]),'quiz_attempts':[a for a in self.state['attempts'] if a['child_id']==c['id'] and a.get('adventure_step_id') and a['activity_kind']=='quiz']} for c in self.state['children'] if c['active'] and c['grade_level']==int(grade) and c.get('adult_id')==self.profile['id']]

    def approve(self,child,step_id,reason):
        step=self.current(child,step_id)
        self.require(step['kind']=='story' and 10<=len(reason.strip())<=1000,'Explain your observed reading review.',400)
        self.require(self.data['checks'].get(child['id'],{}).get(step_id),'A voiced AI reading attempt is required before teacher review.',409)
        self.data['progress'].setdefault(child['id'],{}).setdefault(step_id,{}).update(teacher_approved=True,teacher_note=reason.strip(),status='current')
        return self.progress(child)

    def review_parts(self, child, step_id):
        step = self.current(child, step_id)
        self.require(step['kind'] == 'story', 'Choose the current story.', 400)
        if step['status'] != 'needs_review':
            return {'parts': []}
        material = next((item for item in self.materials(child['grade_level'])
                         if item['id'] == step['material_id'] and item['version'] == step['material_version']), None)
        self.require(material, 'The story version changed. Reopen reading review.', 409)
        checks = self.data['checks'].get(child['id'], {}).get(step_id, {})
        parts = []
        for page, passage in enumerate(english_story_pages(material['body'])):
            for part, text in enumerate(reading_parts(passage['english'])):
                evidence = checks.get(f'{page}:{part}')
                if evidence and not evidence['passed']:
                    parts.append({'page': page, 'part': part, 'text': text, 'status': evidence['recognition_status']})
        return {'parts': parts}

    def save(self,grade,revision,stages):
        old=self.path(grade)
        self.require(old['revision']==revision,'Another edit changed the adventure. Reload before saving.',409)
        self.require(isinstance(stages,list) and 1<=len(stages)<=30,'Use one to thirty complete learning missions.',400)
        available={m['id']:m for m in self.materials(grade)};seen=set();normalized=[];stage_ids=set();previous_rank=0
        for i,stage in enumerate(stages):
            stage_id=stage.get('id',f'stage-{i+1}');band=stage.get('difficulty',mission_difficulty(i,len(stages)))
            self.require(isinstance(stage_id,str) and re.fullmatch(r'[a-zA-Z0-9_-]{1,80}',stage_id) and stage_id not in stage_ids and band in DIFFICULTIES and DIFFICULTIES.index(band)>=previous_rank,'Use unique mission IDs ordered Beginner, Intermediate, Advanced.')
            previous_rank=DIFFICULTIES.index(band);stage_ids.add(stage_id)
            self.require(3<=len(stage.get('title','').strip())<=70 and 4<=len(stage.get('steps',[]))<=200,'Each level needs a title and activities.',400)
            steps=[]
            for step in stage['steps']:
                material=available.get(step['material_id']);self.require(material,'Use available assigned-grade materials only.',403)
                mode=step.get('mode','matching') if material['kind']=='game' else None
                self.require(mode in [None,'matching','word-builder'],'Choose a supported game mode.',400)
                if mode=='word-builder':self.require(all(2<=sum(c.isalpha() for c in pair['en'])<=16 for pair in material.get('body',{}).get('pairs',[])),'Word Garden needs words of 2–16 letters.',400)
                value=self.normalize(material,mode);self.require(value['id'] not in seen,'Each activity/mode belongs to one level only.',400)
                seen.add(value['id']);steps.append(value)
            self.require({'lesson','game','story','quiz'}.issubset(s['kind'] for s in steps),'Every level needs a lesson, game, story and quiz.',400)
            normalized.append({'id':stage_id,'difficulty':band,'title':stage['title'].strip(),'subtitle':str(stage.get('subtitle',''))[:70],'steps':steps})
        for child_id,placement in self.data.get('placements',{}).items():
            child=next((c for c in self.state['children'] if c['id']==child_id),None)
            if child and child['grade_level']==grade and self.progress(child)['legacy_start_preserved']:
                self.require(placement['selected_stage_id'] in stage_ids,'Keep the starting mission IDs of learners who already began.',409)
        result={'revision':revision+1,'stages':normalized,'quiz_pass_percent':80};self.data['paths'][str(grade)]=result
        return result
