import hashlib,io,json,sys,tempfile,unittest,wave
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from offline_collection_server import Store
from restore_offline_collection import restore
class RestoreTests(unittest.TestCase):
 def test_full_restore_preserves_profiles_answers_audio_and_original(self):
  with tempfile.TemporaryDirectory(prefix='LinguaKids # school ') as tmp:
   prepared=Path(tmp)/'prepared';prepared.mkdir();(prepared/'web').mkdir();(prepared/'web/index.html').write_text('app')
   (prepared/'language_check.py').write_text('# bundled language checker')
   (prepared/'translation_vocabulary.json').write_text('{"en":["book"],"fil":["aklat"]}')
   (prepared/'voices/en').mkdir(parents=True)
   (prepared/'voices/en/config.json').write_text('{}')
   store=Store(prepared/'data/collection.sqlite3');profile={'id':'teacher','email':'t@school.test','name':'Teacher','role':'educator','status':'active','grade_levels':[1]}
   store.initialize(profile,'Private!Password',{'children':[],'attempts':[],'materials':[],'records':[]},{});token,_=store.login(profile['email'],'Private!Password')
   child=store.rpc('save_child_profile',{'p_data':{'nickname':'Demo child','grade_level':1}},token)
   store.capture('draft',{'id':'draft','revision':1,'fields':{'answer':'Original typed response'}},token)
   audio=io.BytesIO()
   with wave.open(audio,'wb') as w:w.setparams((1,2,16000,0,'NONE','not compressed'));w.writeframes(b'\x01\x00'*16000)
   store.capture('recording',{'id':'rec','revision':1,'child_id':child,'expected_text':'Read slowly.','language':'en','complete':True},token,audio=audio.getvalue())
   snapshot=store.snapshot()
   snapshot['adventure']={'paths':{},'progress':{},'checks':{},'word_checks':{child:{'slowly':{'flagged':True,'confirmed':True,'revision':1}}}}
   with store.connect() as db:
    db.execute('update state set value=? where id=1',(json.dumps(snapshot),))
    store.event(db,'ai_result',{'operation':'/v1/translation','input':{'text':'Read slowly.','save_history':True,'model_version':'fixture'},'result':{'translation':'Magbasa nang dahan-dahan.'}})
   store.backup()
   (prepared/'preparation.json').write_text(json.dumps({'cloud_account_id':'teacher'}))
   backup=prepared/'data/backups/latest.sqlite3';before=hashlib.sha256(backup.read_bytes()).hexdigest();target=Path(tmp)/'restored'
   self.assertTrue(restore(backup,prepared,target)['original_untouched']);other=Store(target/'data/collection.sqlite3')
   for name in ('language_check.py','translation_vocabulary.json','voices/en/config.json'):
    self.assertEqual((target/name).read_bytes(),(prepared/name).read_bytes())
   self.assertEqual(other.snapshot()['children'][0]['id'],child);self.assertEqual(other.stats()['recordings'],1);self.assertEqual(other.stats()['draft_records'][0]['fields']['answer'],'Original typed response')
   with other.connect() as db:self.assertEqual(db.execute('select audio from recordings').fetchone()[0],audio.getvalue());self.assertEqual(db.execute('select count(*) from sessions').fetchone()[0],0)
   restored_token,_=other.login(profile['email'],'Private!Password')
   self.assertEqual(other.translation_history(restored_token)[0]['source_text'],'Read slowly.')
   words=other.rpc('educator_reading_words',{'p_grade':1,'p_confirmed_only':True},restored_token)
   self.assertEqual(words['rows'][0]['students'][0]['id'],child)
   self.assertEqual(before,hashlib.sha256(backup.read_bytes()).hexdigest())
   with self.assertRaises(ValueError):restore(backup,prepared,target)
 def test_wrong_prepared_account_refuses_restore(self):
  with tempfile.TemporaryDirectory() as tmp:
   prepared=Path(tmp);s=Store(prepared/'source.sqlite3');s.initialize({'id':'owner'},'Private!',{'children':[]},{});(prepared/'preparation.json').write_text('{"cloud_account_id":"someone-else"}')
   with self.assertRaises(ValueError):restore(prepared/'source.sqlite3',prepared,prepared/'new')
if __name__=='__main__':unittest.main()
