import {StudentLanguageProvider,useStudentLanguage} from './student-language';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useNavigate,useSearchParams} from 'react-router-dom';
import {useApp} from '../context';
import {Translator} from '../tools';
import {DailyTranslationMedals,useDailyPractice} from '../translation-practice';
import {AdventureMap} from './AdventureMap';
import {Button,Loading,Notice,Modal} from '../ui';
import {MissionCelebration} from './StudentRewards';
import {FamilyProgress} from './FamilyProgress';
import {MissionWorkspace} from './MissionWorkspace';
import {errorText} from '../domain';
import {uiText} from '../i18n';
import {stopSpeech} from '../speech';
import {AdventureTutorial} from './AdventureTutorial';
import {DailyPracticeReminder,showActivitySuccess} from './student-alerts';

export function StudentAdventure({Reader}){
  const {child}=useApp();
  return <StudentLanguageProvider key={child?.child?.id} learnerId={child?.child?.id} family={child?.family}><AdventureContent Reader={Reader}/></StudentLanguageProvider>;
}
function AdventureContent({Reader}){
  const {language}=useStudentLanguage();
  const {repository,child,locked,childSession,endFamilyLearning}=useApp();
  const navigate=useNavigate();
  const [params,setParams]=useSearchParams();
  const [state,setState]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  const [translationText,setTranslationText]=useState(null);
  const [practiceOnOpen,setPracticeOnOpen]=useState(false);
  const [showTutorial,setShowTutorial]=useState(false);
  const [selected,setSelected]=useState(null),[round,setRound]=useState(0);
  const [earned,setEarned]=useState([]),seenAwards=useRef(null),scope=useRef(child?.token),request=useRef(0);
  const [rewardResult,setRewardResult]=useState(null);
  const {progress:dailyProgress,refresh:refreshDaily}=useDailyPractice(repository,locked&&state?child?.token:null);
  const reducedMotion=child?.child.preferences?.reduced_motion===true;
  scope.current=child?.token;
  const [online,setOnline]=useState(navigator.onLine!==false);
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine!==false);
    window.addEventListener('online',update);window.addEventListener('offline',update);
    return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  useEffect(()=>{
    const old={muted:document.documentElement.dataset.muted,motion:document.documentElement.dataset.reducedMotion};
    document.documentElement.dataset.muted=String(child?.child.preferences?.sound===false);
    document.documentElement.dataset.reducedMotion=String(child?.child.preferences?.reduced_motion===true);
    return()=>{document.documentElement.dataset.muted=old.muted||'false';document.documentElement.dataset.reducedMotion=old.motion||'false';stopSpeech();};
  },[child?.token]);
  const load=useCallback(async()=>{
    if(!child?.token)return;
    const current=++request.current,token=child.token;
    setLoading(true);setError('');
    try{
      const result=await repository.studentRpc('student_adventure_state',{},child.token);
      if(current!==request.current||scope.current!==token)return;
      if(child.family && result?.home_curriculum !== true)
        throw new Error(uiText('Home missions are unavailable right now. Try again shortly.'));
      if(!result?.adventure)throw new Error('The adventure is not prepared yet. Ask your teacher to reopen your learning profile.');
      const badges=result.rewards?.mission_badges||[],ids=new Set(badges.map(b=>`${b.grade_level}:${b.id}`));
      if(seenAwards.current){const added=badges.filter(b=>!seenAwards.current.has(`${b.grade_level}:${b.id}`));if(added.length)setEarned(added);}
      seenAwards.current=ids;setState(result);return result;
    }catch(e){if(current===request.current&&scope.current===token)setError(errorText(e));}
    finally{if(current===request.current&&scope.current===token)setLoading(false);}
  },[repository,child?.token,child?.family]);
  useEffect(()=>{
    scope.current=child?.token;
    setState(null);setSelected(null);setShowTutorial(false);setEarned([]);setRewardResult(null);seenAwards.current=null;
    if(!child||!locked){
      // Student state can clear before HashRouter finishes the logout navigation.
      if (/^#\/student\/?(?:\?|$)/i.test(window.location.hash)) {
        navigate(locked ? '/adult-unlock' : '/login',{replace:true});
      }
      return;
    }
    void load();
    return()=>{request.current++;scope.current=null;};
  },[child?.token,locked,load,navigate]);
  function clearLink(){
    if(child?.initial_activity_id){const {initial_activity_id,...session}=child;childSession(session);}
    if(params.has('activity')||params.has('quiz')){const next=new URLSearchParams(params);next.delete('activity');next.delete('quiz');setParams(next,{replace:true});}
  }
  useEffect(()=>{
    const id=params.get('activity')||params.get('quiz')||child?.initial_activity_id;
    if(!state||!id)return;
    const step=state.adventure.stages.flatMap(s=>s.steps).find(s=>s.id===state.adventure.current_step_id);
    if(step?.material_id===id)start(step);
    else setError('This activity comes later. Finish your current adventure step first.');
    clearLink();
  },[state?.child?.id,params,child?.initial_activity_id]);
  function openStep(step,mission,replay=false){
    const material=state.materials.find(m=>m.id===step.material_id&&m.version===step.material_version);
    if(!material){setError('This material changed. Ask your teacher to update the learning adventure.');return;}
    setError('');setRewardResult(null);setSelected({step,material,missionId:mission.id,revision:state.adventure.revision,replay});setRound(0);
  }
  function start(step){
    if(state.adventure.tutorial_status==='required'){setShowTutorial(true);return;}
    if(step.id!==state.adventure.current_step_id){setError('Finish the current adventure step first.');return;}
    if(step.status==='pending_online_scoring'){setError('Your answers are saved. Wait for the verified online score before continuing.');return;}
    const mission=state.adventure.stages.find(stage=>stage.steps.some(item=>item.id===step.id));
    if(mission)openStep(step,mission);
  }
  async function refreshActivity(){
    const refreshed=await load();
    if(refreshed&&selected&&refreshed.adventure.revision!==selected.revision){
      setSelected(current=>current===selected?null:current);
      setError(uiText('Your teacher updated the adventure. Open the current activity from the refreshed map.'));
    }
  }
  async function finish(answers,submissionId){
    const token=child.token;
    if(!repository.collection&&navigator.onLine===false)throw new Error('Connect to save this adventure step. Your next level opens after the saved result is verified.');
    let value;
    try{
      value=await repository.studentRpc('student_adventure_complete',{
        p_step_id:selected.step.id,p_revision:selected.revision,p_submission_id:submissionId,p_answers:answers,
      },token);
    }catch(e){
      if(e?.status===409&&scope.current===token)await refreshActivity();
      throw e;
    }
    if(scope.current!==token)return value;
    const saved=value.adventure_passed===true&&!value.queued&&value.assessment_type!=='pending_online_scoring';
    const missionComplete=saved&&value.adventure?.stages?.find(stage=>stage.id===selected.missionId)?.status==='completed'
      &&state.adventure.stages.find(stage=>stage.id===selected.missionId)?.status!=='completed';
    setState(current=>({...current,adventure:value.adventure||current.adventure}));
    const refreshed=await load();
    if(scope.current!==token)return value;
    setRewardResult({missionId:selected.missionId,stars:value.stars,
      quizScore:selected.step.kind==='quiz'?{correct:value.correct_count,total:value.total_count}:null,missionComplete});
    const earnedMission=refreshed?.rewards?.mission_badges?.some(badge=>badge.id===selected.missionId)
      &&!state.rewards?.mission_badges?.some(badge=>badge.id===selected.missionId);
    if(saved&&!missionComplete&&!earnedMission)showActivitySuccess({language,reducedMotion});
    return value;
  }
  async function finishTutorial(){
    const token=child.token;
    if(state.adventure.tutorial_status!=='complete'){
      if(!repository.collection&&navigator.onLine===false)throw new Error('Reconnect to save the tutorial and open your next mission.');
      const adventure=await repository.studentRpc('student_complete_tutorial',{},token);
      if(scope.current!==token)return;
      setState(current=>({...current,adventure}));
      if(adventure.tutorial_status==='complete')showActivitySuccess({language,reducedMotion});
    }
    setShowTutorial(false);
  }
  const leaveLearning=()=>{
    stopSpeech();
    if (child?.family) {
      navigate('/login?mode=family',{replace:true});
      endFamilyLearning();
    } else navigate('/adult-unlock');
  };
  if(!child||!state)return <main className="startup-error"><Loading text="Opening your adventure…"/>{error&&<><Notice error>{error}</Notice><Button onClick={load} disabled={loading}>Try again</Button></>}<Button variant="secondary" onClick={leaveLearning}>{child?.family ? uiText('Log out') : '← Back to teacher'}</Button></main>;
  const pending=state.adventure.stages.some(s=>s.steps.some(step=>step.status==='pending_online_scoring'));
  const connection=pending?'awaiting-scoring':repository.collection?'offline-collection':online?'online':'offline';
  const mission=selected&&state.adventure.stages.find(stage=>stage.id===selected.missionId);
  const nextInMission=selected?.replay
    ? mission?.steps.slice(mission.steps.findIndex(step=>step.id===selected.step.id)+1).find(step=>step.status==='completed')
    : mission?.steps.find(step=>step.id===state.adventure.current_step_id&&step.id!==selected.step.id&&step.status==='current');
  const lessonWords=['lesson','story'].includes(selected?.step.kind)
    ? mission?.steps.filter(step=>step.kind==='game'&&step.mode!=='word-builder').flatMap(step=>
      state.materials.find(material=>material.id===step.material_id&&material.version===step.material_version)?.body?.pairs||[])||[]
    : [];
  const celebratedMissionId=earned[0]?.id??(rewardResult?.missionComplete?rewardResult.missionId:null);
  const completedMission=state.adventure.stages.find(stage=>stage.id===celebratedMissionId);
  const unlockedMission=completedMission&&state.adventure.stages[state.adventure.stages.indexOf(completedMission)+1];
  const nextUnlocked=unlockedMission?.status==='active'&&unlockedMission.steps.find(step=>step.id===state.adventure.current_step_id&&step.status==='current');
  const receipt=rewardResult?.missionId===celebratedMissionId?rewardResult:null;
  const showCelebration=Boolean(celebratedMissionId&&(!selected||receipt)&&!showTutorial);
  function closeReader(){
    setSelected(null);clearLink();
    if(!selected?.replay)void load();
  }
  function clearCelebration(){setEarned([]);setRewardResult(null);}
  function returnToMap(){clearCelebration();closeReader();}
  return <>
    <DailyPracticeReminder learnerId={child.child.id} progress={dailyProgress}
      enabled={locked&&!mission&&!showTutorial&&!showCelebration&&translationText===null}
      language={language} reducedMotion={reducedMotion} onStart={()=>{setPracticeOnOpen(true);setTranslationText('');}}/>
    {translationText!==null&&<Modal title={language==='en'?'Translator':'Tagasalin'} onClose={()=>{
      stopSpeech();setTranslationText(null);setPracticeOnOpen(false);void refreshDaily();
    }} wide>
      <Translator student initialText={translationText} initialPractice={practiceOnOpen}/>
    </Modal>}
    {!mission&&!showTutorial&&<AdventureMap onTranslate={()=>setTranslationText('')} student={child.child} adventure={state.adventure} stars={state.stars||0} rewards={state.rewards} connection={connection}
      reducedMotion={reducedMotion} translationMedals={<DailyTranslationMedals progress={dailyProgress} language={language}/>}
      onStart={start} openActiveStep onTeacher={leaveLearning} family={child.family}
      familyProgress={child.family ? <FamilyProgress adventure={state.adventure} daily={dailyProgress}/> : undefined} onTutorial={()=>{setError('');setShowTutorial(true);}} onRefresh={load} busy={loading} error={error}
      onReplay={(step,stage)=>{if(step.status==='completed')openStep(step,stage,true);}}/>}
    {showTutorial&&<AdventureTutorial family={child.family} student={child.child} stars={state.stars||0} connection={connection}
      onTranslate={()=>setTranslationText('')} onComplete={finishTutorial} onClose={()=>setShowTutorial(false)}/>}
    {selected&&mission&&<MissionWorkspace family={child.family} onTranslate={()=>setTranslationText('')} student={child.child} mission={mission}
      missionNumber={state.adventure.stages.indexOf(mission)+(state.adventure.tutorial_status?2:1)}
      step={selected.step} stars={state.stars||0} connection={connection} replay={selected.replay} pairs={lessonWords} onBack={returnToMap}>
        {error&&<Notice error>{error}</Notice>}
        <Reader key={`${selected.step.id}:${round}:${selected.replay}`} material={selected.material} student guidedStep={selected.step}
          guidedMission={mission} distinctGameRounds={state.distinct_game_rounds === true}
          lessonWords={lessonWords} embedded replay={selected.replay}
          onNext={nextInMission?()=>selected.replay?openStep(nextInMission,mission,true):start(nextInMission):undefined}
          storyMaterials={state.materials}
          initialLanguage="en" initialGameMode={selected.step.mode||'matching'} onComplete={selected.replay?undefined:finish}
          onTranslateQuestion={setTranslationText}
          onRetry={()=>setRound(value=>value+1)} onClose={closeReader}/>
      </MissionWorkspace>}
    {showCelebration&&<Modal title={language==='en'?'Congratulations!':'Binabati ka namin!'} onClose={returnToMap}>
      <MissionCelebration badges={earned} quizScore={receipt?.quizScore} starsEarned={receipt?.stars}
        nextMission={nextUnlocked?unlockedMission.title:null} connection={connection} reducedMotion={reducedMotion} language={language}
        onContinue={nextUnlocked?()=>{clearCelebration();start(nextUnlocked);}:returnToMap}
        onReplay={completedMission?.status==='completed'&&completedMission.steps.length?()=>{
          clearCelebration();openStep(completedMission.steps[0],completedMission,true);
        }:undefined}
        onMap={nextUnlocked?returnToMap:undefined}/>
    </Modal>}
  </>;
}
