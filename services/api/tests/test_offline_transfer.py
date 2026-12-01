import hashlib,io,json,zipfile
from uuid import UUID
import pytest
from app.models import CurrentUser
from app.offline_transfer import validate_archive
OWNER='00000000-0000-0000-0000-000000000001';CHILD='00000000-0000-0000-0000-000000000002'
def user():return CurrentUser(id=UUID(OWNER),email='owner@school.test',name='Owner',role='educator',status='active',grade_levels=[1])
def document():return {'format':'linguakids-field-collection-v2','account_id':OWNER,'device_id':OWNER,'package_id':OWNER,'students':[{'id':CHILD,'adult_id':OWNER,'nickname':'Demo child','grade_level':1,'learning_level':'beginner'}],'attempts':[],'recordings':[]}
_DEFAULT_DOCUMENT = object()
def archive(doc=_DEFAULT_DOCUMENT,extra=None,corrupt=False):
 files={'collection.json':json.dumps(document() if doc is _DEFAULT_DOCUMENT else doc).encode(),**(extra or {})};m={n:{'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()} for n,b in files.items()}
 if corrupt:m['collection.json']['sha256']='0'*64
 out=io.BytesIO()
 with zipfile.ZipFile(out,'w') as z:
  for n,b in files.items():z.writestr(n,b)
  z.writestr('manifest.json',json.dumps(m))
 return out.getvalue()
def test_accepts_owner_backup_without_exposing_marking_keys():
 assert validate_archive(archive(),user())['students'][0]['id']==CHILD


@pytest.mark.parametrize('contents', [
 [], None, 'not a document', {'students': []},
 {**document(), 'students': [123]}, {**document(), 'device_id': 123},
])
def test_malformed_backup_returns_readable_422(contents):
 import asyncio
 from fastapi import HTTPException, UploadFile
 from app.offline_transfer import import_backup

 with pytest.raises(HTTPException) as error:
  asyncio.run(import_backup(user(), UploadFile(file=io.BytesIO(archive(contents)))))
 assert error.value.status_code == 422
 assert error.value.detail.startswith('Invalid offline backup:')


def daily_document():
 data = document()
 data['translation_practice_starts'] = {
  CHILD: {'first_day':'2025-12-01', 'sequence_start_day':None},
 }
 data['translation_practice'] = {CHILD: {
  '2025-12-01': {'grade_level':1, 'completed':10},
  '2025-12-02': {'grade_level':1, 'completed':4, 'exercise_version':2},
 }}
 return data


@pytest.mark.parametrize('field,replacement', [
 ('translation_practice', []),
 ('translation_practice', {OWNER:{}}),
 ('translation_practice', {CHILD:{'2025-12-01':{'grade_level':1,'completed':11}}}),
 ('translation_practice', {CHILD:{'2025-12-01':{'grade_level':1,'completed':True}}}),
 ('translation_practice', {CHILD:{'2200-12-01':{'grade_level':1,'completed':1}}}),
 ('translation_practice', {CHILD:{'2025-12-01':{'grade_level':1,'completed':5,'exercise_version':3}}}),
 ('translation_practice', {CHILD:{'2025-12-01':{'grade_level':1,'completed':5,'exercise_sequence_start_day':'2025-12-02'}}}),
 ('translation_practice_starts', {CHILD:{'first_day':'2025-12-01','sequence_start_day':'2025-12-02'}}),
 ('translation_practice_starts', {CHILD:{'first_day':'2025-12-02','sequence_start_day':None}}),
])
def test_invalid_daily_practice_is_rejected_before_any_transfer(field,replacement):
 data = daily_document()
 data[field] = replacement
 with pytest.raises(ValueError, match='[Dd]aily translation'):
  validate_archive(archive(data),user())


def test_daily_practice_keeps_an_explicit_calendar_anchor_and_backfills_old_rows():
 data=daily_document()
 data['translation_practice_starts'][CHILD]['sequence_start_day']='2025-12-01'
 data['translation_practice'][CHILD]['2025-12-02']['exercise_sequence_start_day']=None
 validated=validate_archive(archive(data),user())['translation_practice'][CHILD]
 assert validated['2025-12-01']['exercise_sequence_start_day']=='2025-12-01'
 assert validated['2025-12-02']['exercise_sequence_start_day'] is None


def test_daily_practice_transfer_keeps_first_day_versions_and_is_idempotent(monkeypatch):
 import asyncio
 from types import SimpleNamespace
 import httpx
 from fastapi import UploadFile
 from app import offline_transfer as transfer

 data = daily_document()
 original = archive(data)
 state = {'archive':None,'daily_writes':[]}

 class Client:
  async def post(self,url,**kwargs):
   async for _ in kwargs['content']:pass
   return httpx.Response(200,request=httpx.Request('POST',url))
  async def aclose(self):pass

 class Backend:
  client = Client()
  async def _request(self,method,path,**kwargs):
   if path=='child_profiles':return data['students']
   if path=='rpc/transfer_daily_translation':
    state['daily_writes'].append(kwargs['json'])
    return {'learners_started':1,'days_saved':2}
   assert path=='offline_collection_archives'
   if method=='GET':return [state['archive']] if state['archive'] else []
   if method=='POST':
    state['archive']={'id':OWNER,'status':'saved','result':{}}
    return [state['archive']]
   assert method=='PATCH'
   state['archive'].update(kwargs['json'])

 monkeypatch.setattr(transfer,'service',lambda _:Backend())
 settings = SimpleNamespace(supabase_url='https://example.test',supabase_secret_key='synthetic-key')

 async def scenario():
  first=await transfer.import_backup(user(),UploadFile(file=io.BytesIO(original)),None,settings)
  second=await transfer.import_backup(user(),UploadFile(file=io.BytesIO(original)),None,settings)
  assert first['translation_practice_days_transferred']==2
  assert first['translation_practice_starts_transferred']==1
  assert not first['items_needing_review']
  assert second['repeated'] and second['translation_practice_days_transferred']==0
  assert second['translation_practice_starts_transferred']==0
  assert state['daily_writes']==[{
   'p_owner':OWNER,
   'p_history':{
    CHILD:{'first_day':'2025-12-01','legacy_sequence':True,'days':{
     '2025-12-01':{'grade_level':1,'completed':10,'exercise_version':1,'exercise_sequence_start_day':None},
     '2025-12-02':{'grade_level':1,'completed':4,'exercise_version':2,'exercise_sequence_start_day':None},
    }},
   },
  }]

 asyncio.run(scenario())


@pytest.mark.parametrize('older_revision', [0, 1])
def test_transfer_keeps_changed_quiz_sets_for_review(monkeypatch,older_revision):
 import asyncio
 from types import SimpleNamespace
 import httpx
 from fastapi import UploadFile
 from app import offline_transfer as transfer

 data=document()
 material='00000000-0000-0000-0000-000000000003'
 data['attempts']=[{
  'child_id':CHILD,'grade_level':1,'material_id':material,'material_version':1,
  'submission_id':'00000000-0000-0000-0000-000000000004','answers':{'q':'option'},
  'material_snapshot':{'body':{'quiz_application_revision':older_revision}},
 }]
 calls=[]

 class Client:
  async def post(self,url,**kwargs):
   if 'rest/v1/rpc/student_complete_material' in url:
    calls.append(kwargs['json'])
   return httpx.Response(200,json={},request=httpx.Request('POST',url))
  async def aclose(self):pass

 class Backend:
  client=Client()
  async def _request(self,method,path,**kwargs):
   if path=='child_profiles':return data['students']
   if method=='GET':return []
   if method=='POST':return [{'id':OWNER,'status':'saved'}]

 class Gateway:
  async def _request(self,method,path,**kwargs):
   if path=='learning_attempts':return []
   if path=='learning_materials':
    assert 'quiz_application_revision:body->quiz_application_revision' in kwargs['params']['select']
    return [{'id':material,'grade_level':1,'version':1,'status':'published','kind':'quiz','quiz_application_revision':1}]
   if path=='rpc/open_child_session':return {'token':'synthetic-child-token'}
   raise AssertionError(path)

 monkeypatch.setattr(transfer,'service',lambda _:Backend())
 result=asyncio.run(transfer.import_backup(user(),UploadFile(file=io.BytesIO(archive(data))),
  Gateway(),SimpleNamespace(supabase_url='https://example.test',supabase_secret_key='synthetic',supabase_publishable_key='synthetic')))
 if older_revision==0:
  assert calls==[]
  assert 'quiz questions have changed' in result['pending_details'][0]['reason']
  assert result['activities_added_this_transfer']==0
 else:
  assert calls[0]['p_answers']=={'q':'option'}
  assert result['activities_added_this_transfer']==1
  assert result['items_needing_review']==0

@pytest.mark.parametrize(('avatar','expected'),[(None,'owl'),('turtle','turtle')])
def test_transfer_accepts_legacy_student_profile_with_optional_fields(monkeypatch,avatar,expected):
 import asyncio
 from types import SimpleNamespace
 import httpx
 from fastapi import UploadFile
 from app import offline_transfer as transfer

 doc=document()
 doc['students'][0].pop('learning_level')
 if avatar is not None:
  doc['students'][0]['avatar_key']=avatar
 inserted=[]

 class Client:
  async def post(self,url,**kwargs):
   return httpx.Response(200,json={},request=httpx.Request('POST',url))
  async def aclose(self):
   pass

 class Backend:
  client=Client()
  async def _request(self,method,resource,**kwargs):
   if resource=='child_profiles':
    if method=='GET':
     return []
    inserted.append(kwargs['json'])
    return None
   if resource=='offline_collection_archives' and method=='GET':
    return []
   if resource=='offline_collection_archives' and method=='POST':
    return [{'id':OWNER,'status':'saved'}]
   assert resource=='offline_collection_archives' and method=='PATCH'

 monkeypatch.setattr(transfer,'service',lambda _:Backend())
 result=asyncio.run(transfer.import_backup(user(),UploadFile(file=io.BytesIO(archive(doc))),
                    None,SimpleNamespace(supabase_url='https://example.test',supabase_secret_key='synthetic-key')))
 assert result['students_added_this_transfer']==1
 assert inserted==[{**doc['students'][0],'adult_id':OWNER,'active':True,
                    'avatar_key':expected,'learning_level':'beginner'}]
def test_rejects_other_owner_and_grade():
 d=document();d['account_id']=CHILD
 with pytest.raises(ValueError,match='another educator'):validate_archive(archive(d),user())
 d=document();d['students'][0]['grade_level']=2
 with pytest.raises(ValueError,match='owner or grade'):validate_archive(archive(d),user())
@pytest.mark.parametrize('name',['../private.txt','/etc/passwd','audio\\escape.wav','C:/secret'])
def test_zip_path_traversal_rejected(name):
 with pytest.raises(ValueError,match='Unsafe|Manifest'):validate_archive(archive(extra={name:b'x'}),user())
def test_checksum_corruption_rejected():
 with pytest.raises(ValueError,match='checksum'):validate_archive(archive(corrupt=True),user())
def test_duplicate_student_id_rejected():
 d=document();d['students']*=2
 with pytest.raises(ValueError,match='Duplicate student'):validate_archive(archive(d),user())
def test_audio_cannot_be_assigned_to_another_learner():
 d=document();d['recordings']=[{'id':OWNER,'child_id':OWNER,'file':'audio/'+OWNER+'.wav','sha256':hashlib.sha256(b'audio').hexdigest()}]
 with pytest.raises(ValueError,match='another student'):validate_archive(archive(d,{'audio/'+OWNER+'.wav':b'audio'}),user())

def test_review_recording_filters_by_learner_and_exact_story_step():
 import asyncio
 from app.recording_review import recordings

 class Gateway:
  async def _request(self,method,resource,params):
   if resource=='child_profiles':
    assert params['adult_id']=='eq.'+OWNER
    return [{'id':CHILD,'grade_level':1,'active':True}]
   return [{'id':'archive','result':{'recording_index':[
    {'id':'match','child_id':CHILD,'adventure_step_id':'selected:1:read','audio_object_path':'private'},
    {'id':'other-story','child_id':CHILD,'adventure_step_id':'previous:1:read'},
    {'id':'other-learner','child_id':OWNER,'adventure_step_id':'selected:1:read'},
   ]}}]

 result=asyncio.run(recordings(UUID(CHILD),user(),offset=0,step_id='selected:1:read',gateway=Gateway()))
 assert [row['id'] for row in result['items']]==['match']
def test_changed_manifest_cannot_hide_extra_file():
 raw=archive();out=io.BytesIO(raw)
 with zipfile.ZipFile(out,'a') as z:z.writestr('hidden.txt','x')
 with pytest.raises(ValueError,match='every file'):validate_archive(out.getvalue(),user())

@pytest.mark.parametrize('change',[{'owner_id':CHILD},{'data':{'child_id':OWNER,'grade_level':1,'source_key':'test:1'}},{'data':{'child_id':CHILD,'grade_level':2,'source_key':'test:1'}}])
def test_baseline_cannot_cross_owner_child_or_grade(change):
 d=document();d['classroom_records']=[{'kind':'reading_assessment','owner_id':OWNER,'data':{'child_id':CHILD,'grade_level':1,'source_key':'test:1'},**change}]
 with pytest.raises(ValueError,match='another classroom'):validate_archive(archive(d),user())

def test_retry_skips_existing_baselines_before_applying_batch_limit(monkeypatch):
 import asyncio,httpx
 from types import SimpleNamespace
 from fastapi import UploadFile
 from app import offline_transfer as transfer
 doc=document();doc['classroom_records']=[{'kind':'reading_assessment','owner_id':OWNER,'data':{'child_id':CHILD,'grade_level':1,'source_key':f'test:{i}'}} for i in range(101)]
 observation={'passage':'Fictional form A','words_attempted':40,'miscues':4,'seconds':30,
              'comprehension_correct':0,'comprehension_total':5}
 doc['classroom_records'][-1].update(kind='english_assessment')
 doc['classroom_records'][-1]['data']['observation']=observation
 class Client:
  async def post(self,*args,**kwargs):return httpx.Response(200,json={},request=httpx.Request('POST','https://example.test'))
  async def aclose(self):pass
 class Backend:
  client=Client()
  async def _request(self,method,path,**kwargs):
   if path=='child_profiles':return doc['students']
   if method=='GET':return [{'id':OWNER,'status':'needs_review'}]
   return None
 class Gateway:
  saved=[]
  async def _request(self,method,path,**kwargs):
   if method=='GET':
    key=kwargs['params']['data->>source_key'][3:]
    row=next(r for r in doc['classroom_records'] if r['data']['source_key']==key)
    return [{'data':row['data']}] if key!='test:100' else []
   self.saved.append((path,kwargs['json']['p_data']))
 gateway=Gateway();monkeypatch.setattr(transfer,'service',lambda settings:Backend())
 result=asyncio.run(transfer.import_backup(user(),UploadFile(file=io.BytesIO(archive(doc))),gateway,SimpleNamespace(supabase_url='https://example.test',supabase_secret_key='synthetic-key')))
 assert result['reading_baselines_transferred']==1
 assert gateway.saved==[('rpc/save_english_assessment',{'source_key':'test:100','observation':observation})]
 assert result['items_needing_review']==0

def test_all_grade_account_cannot_mislabel_student_baseline_grade():
 d=document();d['classroom_records']=[{'kind':'reading_assessment','owner_id':OWNER,'data':{'child_id':CHILD,'grade_level':2,'source_key':'test:1'}}]
 owner=user();owner.grade_levels=[1,2,3,4,5,6]
 with pytest.raises(ValueError,match='another classroom'):validate_archive(archive(d),owner)

@pytest.mark.parametrize('tutorial',[False,True])
@pytest.mark.parametrize('changed_sequence',[False,True])
@pytest.mark.parametrize('inactive',[False,True])
def test_guided_backup_replays_through_mission_checker_or_stays_pending(monkeypatch,changed_sequence,inactive,tutorial):
 import asyncio,httpx
 from types import SimpleNamespace
 from fastapi import UploadFile
 from app import offline_transfer as transfer
 mid='00000000-0000-0000-0000-000000000003';sid='00000000-0000-0000-0000-000000000004'
 step={'id':mid+':1:read','material_id':mid,'material_version':1,'kind':'lesson'}
 cloud={'revision':1,'stages':[{'id':'mission-1','steps':[step]}]}
 doc=document();doc['students'][0]['active']=not inactive;doc['attempts']=[{'submission_id':sid,'material_id':mid,'material_version':1,'grade_level':1,'child_id':CHILD,'answers':{},'adventure_step_id':step['id'],'adventure_revision':1,'correct_count':999}]
 doc['adventure']={'paths':{'1':{**cloud,'revision':2 if changed_sequence else 1}}}
 if tutorial:doc['adventure']['tutorials']={CHILD:True}
 calls=[]
 class Client:
  async def post(self,url,**kwargs):
   if '/rpc/student_' in url:
    calls.append((url,kwargs['json']));assert 'correct_count' not in kwargs['json']
   return httpx.Response(200,json={'adventure':cloud,'adventure_passed':True},request=httpx.Request('POST',url))
  async def aclose(self):pass
 class Backend:
  client=Client()
  async def _request(self,method,path,**kwargs):
   if path=='child_profiles':return doc['students']
   if path=='offline_collection_archives' and method=='GET':return []
   if path=='offline_collection_archives' and method=='POST':return [{'id':OWNER,'status':'needs_review'}]
 class Gateway:
  async def _request(self,method,path,**kwargs):
   if path=='learning_attempts':return []
   if path=='learning_materials':return [{'id':mid,'grade_level':1,'version':1,'status':'published','owner_id':None}]
   if path=='rpc/educator_adventure':return cloud
   if path=='rpc/educator_adventure_progress':return [{'child_id':CHILD,'adventure':cloud,'quiz_attempts':[]}]
   if path=='rpc/open_child_session':
    assert not inactive
    return {'token':'synthetic-token'}
   raise AssertionError(path)
 monkeypatch.setattr(transfer,'service',lambda settings:Backend())
 result=asyncio.run(transfer.import_backup(user(),UploadFile(file=io.BytesIO(archive(doc))),Gateway(),SimpleNamespace(supabase_url='https://example.test',supabase_secret_key='synthetic-key',supabase_publishable_key='synthetic-publishable')))
 if tutorial and not inactive:
  tutorial_call=calls.pop(0)
  assert tutorial_call[0].endswith('/rpc/student_complete_tutorial') and tutorial_call[1]=={'p_token':'synthetic-token'}
  assert result['tutorials_synced']==1
 else:
  assert result['tutorials_synced']==0
 if changed_sequence or inactive:
  assert not calls and result['items_needing_review']>=1 and result['activities_added_this_transfer']==0
 else:
  assert calls[0][0].endswith('/rpc/student_adventure_complete')
  assert calls[0][1]['p_step_id']==step['id'] and result['guided_responses_checked']==1 and result['activities_added_this_transfer']==1

def test_rejects_tutorial_completion_for_learner_outside_archive():
 d=document();d['adventure']={'tutorials':{OWNER:True}}
 with pytest.raises(ValueError,match='Invalid tutorial completions'):validate_archive(archive(d),user())

def test_saved_backup_resumes_after_reading_review_without_duplicate_results(monkeypatch):
 import asyncio,httpx
 from types import SimpleNamespace
 from fastapi import UploadFile
 from app import offline_transfer as transfer,offline_retry
 mid='00000000-0000-0000-0000-000000000003';sid='00000000-0000-0000-0000-000000000004'
 step={'id':mid+':1:read','material_id':mid,'material_version':1,'kind':'story'}
 path={'revision':1,'stages':[{'id':'mission-1','steps':[step]}]}
 doc=document();doc['attempts']=[{'submission_id':sid,'material_id':mid,'material_version':1,'grade_level':1,'child_id':CHILD,'answers':{},'adventure_step_id':step['id'],'adventure_revision':1,'correct_count':999}]
 doc['adventure']={'paths':{'1':path}}
 raw=archive(doc);state={'saved':False,'reading_reviewed':False,'gate_calls':0,'archive':None}
 class Client:
  def __init__(self):self.download=httpx.AsyncClient(transport=httpx.MockTransport(lambda request:httpx.Response(200,content=raw)))
  def stream(self,*args,**kwargs):return self.download.stream(*args,**kwargs)
  async def post(self,url,**kwargs):
   if '/rpc/student_adventure_complete' in url:
    state['gate_calls']+=1;assert 'correct_count' not in kwargs['json']
    if not state['reading_reviewed']:return httpx.Response(409,json={'message':'Reading review required'},request=httpx.Request('POST',url))
    state['saved']=True
    return httpx.Response(200,json={'adventure':path,'adventure_passed':True},request=httpx.Request('POST',url))
   if hasattr(kwargs.get('content'),'__aiter__'):
    async for _ in kwargs['content']:pass
   return httpx.Response(200,json={},request=httpx.Request('POST',url))
  async def aclose(self):await self.download.aclose()
 class Backend:
  def __init__(self):self.client=Client()
  async def _request(self,method,resource,**kwargs):
   if resource=='child_profiles':return doc['students']
   if resource=='offline_collection_archives':
    if method=='GET':return [state['archive']] if state['archive'] else []
    if method=='POST':state['archive']={'id':OWNER,'status':'needs_review',**kwargs['json']};return [state['archive']]
    if method=='PATCH':state['archive'].update(kwargs['json']);return None
   raise AssertionError(resource)
 class Gateway:
  async def _request(self,method,resource,**kwargs):
   if resource=='offline_collection_archives':
    assert kwargs['params']['owner_id']=='eq.'+OWNER;return [state['archive']]
   if resource=='learning_attempts':return [{'id':sid,'child_id':CHILD,'material_id':mid,'material_version':1}] if state['saved'] else []
   if resource=='learning_materials':return [{'id':mid,'grade_level':1,'version':1,'status':'published','owner_id':None}]
   if resource=='rpc/educator_adventure':return path
   if resource=='rpc/educator_adventure_progress':return [{'child_id':CHILD,'adventure':{'stages':[{'steps':[{**step,'status':'completed' if state['saved'] else 'current'}]}]},'quiz_attempts':[]}]
   if resource=='rpc/open_child_session':return {'token':'synthetic-token'}
   raise AssertionError(resource)
 settings=SimpleNamespace(supabase_url='https://example.test',supabase_secret_key='synthetic-key',supabase_publishable_key='synthetic-public')
 monkeypatch.setattr(transfer,'service',lambda _:Backend())
 async def scenario():
  gateway=Gateway()
  first=await transfer.import_backup(user(),UploadFile(file=io.BytesIO(raw)),gateway,settings)
  assert first['items_needing_review']==1 and not state['saved']
  # Separate teacher review changes the trusted server gate, not the ZIP flags.
  state['reading_reviewed']=True
  second=await offline_retry.retry_archive(UUID(OWNER),user(),gateway,settings)
  assert second['items_needing_review']==0 and second['activities_added_this_transfer']==1
  third=await offline_retry.retry_archive(UUID(OWNER),user(),gateway,settings)
  assert third['repeated'] is True and state['gate_calls']==2
  assert third['activities_added_this_transfer']==0 and third['students_added_this_transfer']==0
 asyncio.run(scenario())
