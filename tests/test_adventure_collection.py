import io,json,sys,tempfile,unittest,uuid,zipfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from offline_collection_server import Store,CollectionError
from adventure_learning import Adventure,mix_starter_steps


def test_starter_steps_interleave_formats_and_keep_quizzes_last():
    def step(id, kind, mode=None):
        return {'id':id,'kind':kind,'mode':mode}

    steps=[
        step('slide1','lesson'),step('slide2','lesson'),step('words','vocabulary'),
        step('match1','game','matching'),step('build1','game','word-builder'),
        step('match2','game','matching'),step('build2','game','word-builder'),
        step('read','story'),step('quiz1','quiz'),step('quiz2','quiz'),
    ]
    assert [item['id'] for item in mix_starter_steps(steps)] == [
        'slide1','match1','read','build1','slide2','match2','build2','words','quiz1','quiz2',
    ]


def test_only_unused_generated_local_paths_switch_to_curated_defaults():
    lesson={'id':'lesson','kind':'lesson'}
    generated=[{'id':'stage-1','steps':[lesson,{'id':'extra','kind':'lesson'},{'id':'match','kind':'game'}]}]
    curated=[{'id':'stage-1','steps':[lesson,{'id':'match','kind':'game'}]}]

    def path_for(started,revision,stages=generated):
        state={'materials':[],'attempts':[],'children':[{'id':'learner','grade_level':1}],
               'adventure':{'paths':{'1':{'revision':revision,'stages':stages}},'started':{'learner':started}}}
        engine=Adventure(state,{'grade_levels':[1]},lambda condition,*_:None)
        engine.grade_starter=lambda grade,*,legacy=False,mixed=True: generated if legacy else curated
        return engine.path(1)

    assert path_for(False,1) == {'revision':2,'stages':curated}
    assert path_for(True,1)['stages']==generated
    assert path_for(False,3)['stages']==generated
    custom=[{'id':'teacher-mission','steps':[lesson]}]
    assert path_for(False,1,custom)['stages']==custom


def test_grade_paths_require_only_the_authored_activities():
    curriculum_path = Path(__file__).resolve().parents[1] / 'apps/linguakids_web/src/preview-curriculum.json'
    curriculum = json.loads(curriculum_path.read_text(encoding='utf-8'))
    materials = curriculum['materials'] + [
        {'id': f'library-story-{grade}', 'kind': 'story', 'title': 'Shared library story',
         'version': 1, 'grade_level': grade, 'status': 'published',
         'body': {'pages': [{'english': 'The shared library story stays available.'}]}}
        for grade in range(1, 7)
    ]
    engine = Adventure({'materials': materials, 'attempts': [], 'children': []},
                       {'id': 'teacher', 'grade_levels': list(range(1, 7))},
                       lambda condition, message, *_: unittest.TestCase().assertTrue(condition, message))
    story_texts = set()
    by_id = {material['id']: material for material in materials}
    def activity(step):
        return step['material_id'], step['material_version'], step.get('mode', 'read')

    for grade in range(1, 7):
        stages = engine.path(grade)['stages']
        assert len(stages) == 6
        for stage, expected in zip(stages, curriculum['stages'][str(grade)], strict=True):
            assert (stage['title'], stage['difficulty']) == (expected['title'], expected['difficulty'])
            assert [activity(step) for step in stage['steps']] == [activity(step) for step in expected['steps']]
            story = by_id[next(step['material_id'] for step in stage['steps'] if step['kind'] == 'story')]
            assert story['grade_level'] == grade
            pages = story['body']['pages']
            assert all(page['english'].strip() and page['filipino'].strip() for page in pages)
            story_text = ' '.join(page['english'] for page in pages)
            assert story_text not in story_texts
            story_texts.add(story_text)
            quiz = by_id[next(step['material_id'] for step in stage['steps'] if step['kind'] == 'quiz')]
            game = by_id[next(step['material_id'] for step in stage['steps'] if step['kind'] == 'game')]
            game_words = {term.strip().casefold() for pair in game['body']['pairs'] for term in pair.values()}
            questions = quiz['body']['questions']
            assert len(questions) == len({q['prompt'] for q in questions}), stage['title']
            assert not any(q['prompt'].startswith('Which Filipino word or phrase') for q in questions), stage['title']
            for question in questions:
                options = question['options']
                assert len(options) == len({o['text'] for o in options})
                assert question['correct_option_id'] in {o['id'] for o in options}
                correct = next(o for o in options if o['id'] == question['correct_option_id'])
                assert not game_words.intersection(correct.get(key, '').casefold().strip()
                                                   for key in ('text', 'text_fil')), stage['title']
        assert any(material['id'] == f'library-story-{grade}' for material in engine.materials(grade))
        assert engine.save(grade, 1, stages)['stages'] == stages


class AdventureCollectionTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.path=Path(self.temp.name)/'collection.sqlite3';self.store=Store(self.path)
        self.profile={'id':'teacher','email':'fixture@example.invalid','role':'educator','status':'active','grade_levels':[1]}
        materials=[]
        story_pages = [{'english': 'We read a story.', 'filipino': 'Nagbabasa kami ng kuwento.'},
                       {'english': 'We like the book.', 'filipino': 'Gusto namin ang aklat.'},
                       {'english': 'We turn the page.', 'filipino': 'Binubuklat namin ang pahina.'}]
        for kind,body in [('lesson',{'english':'Read the words.'}),('game',{'pairs':[{'en':'cat','fil':'pusa'}]}),('story',{'pages':story_pages}),('quiz',{'questions':[{'id':f'q{i}','prompt':f'Question {i}','options':[{'id':'a','text':'Correct fixture'},{'id':'b','text':'Other fixture'}]} for i in range(5)]})]:
            materials.append({'id':kind,'kind':kind,'title':'Fixture '+kind,'version':1,'grade_level':1,'status':'published','body':body})
        self.store.initialize(self.profile,'Fixture password 1!',{'materials':materials,'children':[],'records':[],'attempts':[],'favorites':[]}, {'quiz':{f'q{i}':'a' for i in range(5)}})
        self.adult,_=self.store.login(self.profile['email'],'Fixture password 1!')
        self.child=self.store.rpc('save_child_profile',{'p_data':{'nickname':'Fictional learner','grade_level':1}},self.adult)
        self.token=self.store.rpc('open_child_session',{'p_child_id':self.child},self.adult)['token']
    def tearDown(self):self.temp.cleanup()
    def state(self):return self.store.student_rpc('student_adventure_state',{'p_token':self.token})
    def test_translation_keeps_the_exercise_version_and_sequence_for_an_in_progress_day(self):
        def daily(**params):
            return self.store.student_rpc('student_translation_daily', {'p_token': self.token, **params})

        opened = daily()
        day = opened['day']
        self.assertEqual((opened['completed'], opened['exercise_version']), (0, 2))
        legacy = daily(p_day=day, p_position=1)
        self.assertEqual((legacy['completed'], legacy['exercise_version']), (1, 1))
        stale = daily(p_day=day, p_position=2, p_exercise_version=2)
        self.assertEqual((stale['completed'], stale['exercise_version']), (1, 1))
        saved = daily(p_day=day, p_position=2)
        self.assertEqual((saved['completed'], saved['exercise_version']), (2, 1))
        self.assertEqual(saved['exercise_sequence_start_day'], opened['first_day'])
    def finish(self,step=None,answers=None,submission=None):
        state=self.state()['adventure'];return self.store.student_rpc('student_adventure_complete',{'p_token':self.token,'p_step_id':step or state['current_step_id'],'p_revision':state['revision'],'p_submission_id':submission or str(uuid.uuid4()),'p_answers':answers or {}})
    def get_to_story(self):
        self.store.student_rpc('student_complete_tutorial',{'p_token':self.token})
        self.finish();self.finish(answers={'cat':'pusa'});self.finish(answers={'cat':'pusa'})
        self.assertEqual(self.state()['adventure']['current_step_id'],'story:1:read')
    def pass_story(self):
        return self.finish(answers={'_visited_pages':[0,1,2]})

    def test_same_game_uses_distinct_answers_for_each_mission_step(self):
        material = next(row for row in self.store.snapshot()['materials'] if row['id'] == 'game')
        state = self.store.snapshot()
        game = next(row for row in state['materials'] if row['id'] == material['id'])
        game['body']['pairs'] = [{'en': word, 'fil': meaning} for word, meaning in
                                 [('cap', 'sumbrero'), ('map', 'mapa'), ('bag', 'supot'), ('cat', 'pusa')]]
        with self.store.connect() as db:
            db.execute('update state set value=? where id=1', (json.dumps(state),))

        self.store.student_rpc('student_complete_tutorial', {'p_token': self.token})
        self.finish()
        pairs = {'matching': {'bag': 'supot', 'cat': 'pusa'},
                 'word-builder': {'cap': 'sumbrero', 'map': 'mapa'}}
        for _ in range(2):
            step_id = self.state()['adventure']['current_step_id']
            mode = step_id.split(':')[-1]
            wrong_set = pairs['matching' if mode == 'word-builder' else 'word-builder']
            with self.assertRaisesRegex(CollectionError, 'Finish each word pair'):
                self.finish(answers=wrong_set)
            self.assertEqual(self.state()['adventure']['current_step_id'], step_id)
            submission = str(uuid.uuid4())
            result = self.finish(answers=pairs[mode], submission=submission)
            self.assertEqual((result['correct_count'], result['total_count']), (2, 2))
            replay = self.finish(step=step_id, answers=pairs[mode], submission=submission)
            self.assertEqual(replay['id'], result['id'])
        self.assertEqual(self.state()['adventure']['current_step_id'], 'story:1:read')


    def test_daily_translation_badges_are_scoped_persistent_and_once_per_manila_day(self):
        from unittest.mock import patch

        def daily(store, day=None, position=None, token=None):
            return store.student_rpc('student_translation_daily', {
                'p_token': token or self.token, 'p_day': day, 'p_position': position,
            })

        with patch('offline_collection_server.translation_practice_day', return_value='2026-11-30'):
            first_visit = daily(self.store)
            self.assertEqual(first_visit['completed'], 0)
            self.assertEqual(first_visit['first_day'], '2026-11-30')
            self.assertEqual(first_visit['sequence_start_day'], '2026-11-30')
            self.assertEqual(daily(self.store, '2026-11-30', 2)['completed'], 0)
            with self.assertRaises(CollectionError):
                daily(self.store, token='another-token')
            for position in range(1, 11):
                result = daily(self.store, '2026-11-30', position)
                self.assertEqual(result['completed'], position)
                self.assertEqual(result['earned_days'], int(position == 10))
            self.assertEqual(daily(self.store, '2026-11-30', 10), result)
            self.assertEqual(daily(Store(self.path)), result)
            self.assertEqual(result['recent_days'], ['2026-11-30'])
            self.assertEqual(self.store.snapshot()['attempts'], [])

        with patch('offline_collection_server.translation_practice_day', return_value='2026-12-01'):
            rollover = daily(self.store, '2026-11-30', 1)
            self.assertEqual(rollover['completed'], 0)
            self.assertEqual(rollover['earned_days'], 1)
            self.assertEqual(rollover['first_day'], '2026-11-30')
            for position in range(1, 11):
                result = daily(self.store, '2026-12-01', position)
            self.assertEqual(result['earned_days'], 2)
            self.assertEqual(result['recent_days'], ['2026-12-01', '2026-11-30'])

        raw, _ = self.store.export()
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            exported = json.loads(archive.read('collection.json'))
        self.assertEqual(exported['translation_practice_starts'][self.child], {
            'first_day':'2026-11-30','sequence_start_day':'2026-11-30',
        })
        self.assertEqual(
            [(day, row['completed']) for day, row in exported['translation_practice'][self.child].items()],
            [('2026-11-30', 10), ('2026-12-01', 10)],
        )

    def test_skip_and_legacy_bypass_are_rejected_without_losing_data(self):
        state=self.state();self.assertEqual(len(state['adventure']['stages']),1)
        with self.assertRaises(CollectionError):self.finish('quiz:1:read',{'q0':'a'})
        with self.assertRaises(CollectionError):self.store.student_rpc('student_complete_material',{'p_token':self.token,'p_material_id':'quiz','p_version':1,'p_submission_id':'bypass','p_answers':{f'q{i}':'a' for i in range(5)}})
        self.assertEqual(self.store.snapshot()['attempts'],[])
    def test_story_pages_and_80_percent_are_required_and_retries_are_retained(self):
        self.get_to_story()
        before=len(self.store.snapshot()['attempts'])
        with self.assertRaises(CollectionError) as unfinished:
            self.finish(answers={'_visited_pages':[0,2]})
        self.assertEqual(unfinished.exception.status,409)
        self.assertIn('Visit every story page',str(unfinished.exception))
        self.assertEqual(len(self.store.snapshot()['attempts']),before)
        self.assertEqual(self.state()['adventure']['current_step_id'],'story:1:read')
        self.pass_story()
        failed=self.finish(answers={f'q{i}':'b' for i in range(5)});self.assertFalse(failed['adventure_passed'])
        self.assertEqual(self.state()['adventure']['current_step_id'],'quiz:1:read')
        sid=str(uuid.uuid4());passed=self.finish(answers={f'q{i}':'a' if i<4 else 'b' for i in range(5)},submission=sid)
        self.assertTrue(passed['adventure_passed']);self.assertIsNone(passed['adventure']['current_step_id'])
        repeated=self.finish('quiz:1:read',{f'q{i}':'a' if i<4 else 'b' for i in range(5)},sid)
        self.assertEqual(repeated['id'],passed['id'])
        self.assertEqual(len([a for a in Store(self.path).snapshot()['attempts'] if a['activity_kind']=='quiz']),2)
    def test_legacy_silence_creates_no_evidence_and_does_not_block_reading(self):
        self.get_to_story();p={'step_id':'story:1:read','page':0,'part':0}
        result=self.store.adventure_rpc('adventure_record_reading',{**p,'result':{'speech_detected':False,'recognition_status':'no_speech'}},student=self.token)
        self.assertFalse(result['recorded'])
        self.adult,_=self.store.login(self.profile['email'],'Fixture password 1!')
        with self.assertRaises(CollectionError):self.store.rpc('approve_adventure_reading',{'p_child_id':self.child,'p_step_id':p['step_id'],'p_reason':'I observed the whole story.'},self.adult)
        self.store.adventure_rpc('adventure_record_reading',{**p,'result':{'speech_detected':True,'recognition_status':'unclear','expected_word_count':4,'matched_words':[]}},student=self.token)
        self.assertTrue(self.pass_story()['adventure_passed'])
    def test_unverified_offline_quiz_saves_answers_but_never_unlocks(self):
        self.get_to_story();self.pass_story()
        with self.store.connect() as db:db.execute("update settings set value='{}' where key='answer_keys'")
        result=self.finish(answers={f'q{i}':'a' for i in range(5)})
        self.assertEqual(result['assessment_type'],'pending_online_scoring');self.assertFalse(result['adventure_passed'])
        with self.assertRaises(CollectionError):self.finish(answers={f'q{i}':'a' for i in range(5)})
        self.assertEqual(self.state()['adventure']['stages'][0]['steps'][-1]['status'],'pending_online_scoring')

    def test_successful_retries_remove_only_resolved_teacher_reviews(self):
        self.get_to_story()
        def check(page, status, words=()):
            return self.store.adventure_rpc('adventure_record_reading', {
                'step_id': 'story:1:read', 'page': page, 'part': 0,
                'result': {'speech_detected': True, 'recognition_status': status,
                           'expected_word_count': 4, 'matched_words': list(words)},
            }, student=self.token)

        def story_status():
            return self.state()['adventure']['stages'][0]['steps'][-2]['status']

        check(0, 'unclear')
        check(1, 'unclear')
        self.assertEqual(story_status(), 'current')
        check(0, 'recognized', 'we read a story'.split())
        self.assertEqual(story_status(), 'current')
        check(1, 'recognized', 'we like the book'.split())
        self.assertEqual(story_status(), 'current')
        with self.assertRaises(CollectionError):
            self.finish()
        check(1, 'unclear')
        self.assertEqual(story_status(), 'current')

    def test_word_report_uses_latest_usable_check_and_teacher_confirmation(self):
        self.get_to_story()
        self.adult, _ = self.store.login(self.profile['email'], 'Fixture password 1!')
        query = {'p_grade': 1, 'p_search': 'STOR'}
        check = {'step_id': 'story:1:read', 'page': 0, 'part': 0}
        def record(recognition_status, story_correct):
            results = [{'word': word, 'correct': word != 'story' or story_correct} for word in ('We', 'read', 'a', 'story')]
            model = {'recognition_status': recognition_status, 'speech_detected': recognition_status != 'no_speech',
                     'expected_word_count': 4, 'matched_words': [item['word'] for item in results if item['correct']],
                     'word_results': results, 'extra_words': []}
            self.store.adventure_rpc('adventure_record_reading', {**check, 'result': model}, student=self.token)

        record('no_speech', False)
        record('unclear', False)
        self.assertEqual(self.store.rpc('educator_reading_words', query, self.adult)['total'], 0)
        record('recognized', False)
        row = self.store.rpc('educator_reading_words', query, self.adult)['rows'][0]
        self.assertEqual((row['word'], row['affected'], row['tested'], row['percentage']), ('story', 1, 1, 100))
        self.assertEqual(row['students'][0]['nickname'], 'Fictional learner')
        decision = {'p_child_id': self.child, 'p_word': 'story', 'p_revision': row['students'][0]['revision'], 'p_observed_issue': True}
        self.store.rpc('review_reading_word', decision, self.adult)
        with self.assertRaises(CollectionError):
            self.store.rpc('review_reading_word', decision, self.adult)
        confirmed = {**query, 'p_confirmed_only': True}
        row = self.store.rpc('educator_reading_words', confirmed, self.adult)['rows'][0]
        self.assertTrue(row['students'][0]['confirmed'])
        self.assertEqual(Store(self.path).rpc('educator_reading_words', confirmed, self.adult)['total'], 1)
        record('recognized', True)
        row = self.store.rpc('educator_reading_words', confirmed, self.adult)['rows'][0]
        self.store.rpc('review_reading_word', {**decision, 'p_revision': row['students'][0]['revision'],
                                              'p_observed_issue': False}, self.adult)
        self.assertEqual(self.store.rpc('educator_reading_words', query, self.adult)['total'], 0)
        record('recognized', False)
        record('recognized', True)
        self.assertEqual(self.store.rpc('educator_reading_words', query, self.adult)['total'], 0)
        with self.assertRaises(CollectionError):
            self.store.rpc('educator_reading_words', {'p_grade': 2}, self.adult)
        with self.assertRaises(CollectionError):
            self.store.rpc('educator_reading_words', query)

    def test_local_approval_progress_and_path_survive_backup_and_export(self):
        self.get_to_story();self.pass_story()
        self.assertEqual(Store(self.path).student_rpc('student_adventure_state',{'p_token':self.token})['adventure']['current_step_id'],'quiz:1:read')
        raw,_=self.store.export()
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            data=json.loads(archive.read('collection.json'));self.assertIn('adventure',data)
            self.assertTrue(any(a.get('adventure_step_id')=='story:1:read' for a in data['attempts']))

if __name__=='__main__':unittest.main()
