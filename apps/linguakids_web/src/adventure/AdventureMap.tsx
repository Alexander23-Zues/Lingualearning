import {useStudentLanguage, StudentLanguageSwitch} from './student-language';
import React, {useEffect,useLayoutEffect,useRef,useState} from 'react';
import '@fontsource-variable/nunito';
import {LazyMotion,domAnimation,m,useReducedMotion} from 'framer-motion';
import {Landscape,Mascot} from './Landscape';
import {BrandWordmark, Modal} from '../ui';
import {ListenButton} from '../listen-button';
import {ReadingGuideExample} from './AdventureTutorial';
import {stopSpeech} from '../speech';
import type {AdventureState,AdventureStep,ConnectionStatus,MapStage,StudentProfile,MissionRewards} from './types';
import {StudentRewards} from './StudentRewards';
import {missionTopicArt} from './mission-art';
import {MissionTrail,missionActivity,missionPercent} from './MissionTrail';
import './adventure.css';

interface Props {
  student:StudentProfile;
  adventure:AdventureState;
  stars:number;
  rewards?:MissionRewards;
  connection:ConnectionStatus;
  reducedMotion?:boolean;
  onStart:(step:AdventureStep)=>void;
  onReplay?:(step:AdventureStep,stage:MapStage)=>void;
  onTranslate?:()=>void;
  onPhoto?:()=>void;
  onPractice?:()=>void;
  onDictionary?:()=>void;
  onTeacher:()=>void;
  family?:boolean;
  onTutorial?:()=>void;
  onRefresh?:()=>void;
  busy?:boolean;
  error?:string;
  preview?:boolean;
  openActiveStep?:boolean;
  translationMedals?:React.ReactNode;
  familyProgress?:React.ReactNode;
  previewControls?:React.ReactNode;
}
const connectionLabels:Record<ConnectionStatus,{en:string;fil:string}>={
  online:{en:'School records online',fil:'Online · tala sa paaralan'},
  'offline-collection':{en:'Saving on this device',fil:'Tala sa device na ito'},
  offline:{en:'Offline',fil:'Walang koneksyon'},
  'awaiting-scoring':{en:'Awaiting online score',fil:'Hinihintay ang online score'},
};
const avatars:Record<string,string>={owl:'🦉',turtle:'🐢',cat:'🐱',butterfly:'🦋',star:'⭐'};

function Glyph({kind}:{kind:string}){
  const paths:Record<string,React.ReactNode>={
    back:<><path d="m10 5-7 7 7 7M3 12h18"/></>,
    book:<><path d="M12 6Q6 2 2 5v15q5-3 10 0 5-3 10 0V5q-4-3-10 1Z" fill="#ffecb4"/><path d="M12 6v14M5 8l4 1M5 12l4 1M15 9l4-1M15 13l4-1"/></>,
    translate:<><path d="M3 4h12v10H9l-4 4v-4H3z" fill="#d1f4e9"/><path d="M17 9h4v10h-2v3l-3-3h-5v-2M6 11l2.5-4 2.5 4M7 10h3"/></>,
    camera:<><path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="3.5"/></>,
    practice:<><path d="M5 3h11v18H5zM8 8h5M8 12h3"/><path d="m12 17 7-8 2 2-7 8-3 1z" fill="#fff5d7"/></>,
    dictionary:<><path d="M4 4h13a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2V4Zm0 13h15m-11-4 2-5 2 5m-3.5-1.5h3M15 9h1m-1 3h1"/></>,
    help:<><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3h.01"/></>,
    game:<><path d="M7 7h10q3 0 4 5l1 5q0 4-3 2l-3-3H8l-3 3q-3 2-3-2l1-5q1-5 4-5Z" fill="#b6db79"/><path d="M7 10v5M4.5 12.5h5M16 11h.1M19 14h.1"/></>,
    badge:<><path d="M7 3h10v7q0 6-5 6t-5-6ZM7 5H3v3q0 4 4 4M17 5h4v3q0 4-4 4M12 16v5M7 21h10" fill="#ffc944"/><path d="m12 6 1 2 2 .3-1.5 1.4.4 2.1-1.9-1-1.9 1 .4-2.1L9 8.3l2-.3Z"/></>,
    lock:<><rect x="5" y="10" width="14" height="12" rx="3" fill="#d8ba78"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 15v3"/></>,
    database:<><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v13q8 6 16 0V5M4 11q8 6 16 0"/><path d="m9 17 2 2 4-4"/></>,
  };
  return <span className="quest-glyph" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[kind]||paths.book}</svg></span>;
}
function Stars({stage,language}:{stage:MapStage;language:'en'|'fil'}){
  const count=stage.status==='completed'?3:Math.floor(stage.completed/Math.max(stage.total,1)*3);
  return <span className="quest-stage-stars" aria-label={language==='en'?`${count} of 3 stars`:`${count} sa 3 bituin`}>{[0,1,2].map(i=><span key={i} aria-hidden="true" className={i<count?'is-earned':''}>★</span>)}</span>;
}
function Scene({index, topicArt, prioritized}:{index:number; topicArt?:string; prioritized:boolean}){
  if(topicArt) return <div className="quest-card-scene quest-topic-scene" aria-hidden="true">
    <img src={topicArt} alt="" draggable="false" loading={prioritized?'eager':'lazy'} decoding="async"/>
  </div>;
  return <div className={`quest-card-scene scene-${index%5}`} aria-hidden="true"><img src="/assets/adventure/storybook-stage-atlas.png" alt="" draggable="false" decoding="async" style={{transform:`translateX(-${(index%5)*20}%)`}}/>{index%5===1&&<div className="quest-letter-tiles"><span>W</span><span>D</span></div>}</div>;
}

export function AdventureMap({student,adventure:academic,stars,rewards,connection,reducedMotion=false,onStart,onReplay,onTeacher,family=false,onTranslate,onPhoto,onPractice,onDictionary,onTutorial,onRefresh,busy=false,error='',preview=false,openActiveStep=false,previewControls,translationMedals,familyProgress}:Props){
  const tutorial=academic.tutorial_status;
  const tutorialRequired=tutorial==='required';
  const tutorialStage:MapStage={
    id:'tutorial',title:'Tutorial',subtitle:'Alamin kung paano maglaro at matuto',
    status:tutorialRequired?'active':tutorial==='complete'?'completed':'not-assigned',
    steps:[],completed:tutorial==='complete'?1:0,total:1,
  };
  const adventure=tutorial&&onTutorial?{
    ...academic,stages:[tutorialStage,...academic.stages.map((stage):MapStage=>tutorialRequired?{...stage,status:'locked'}:stage)],
    current_step_id:tutorialRequired?null:academic.current_step_id,
  }:academic;
  const systemReduced=useReducedMotion();
  const calm=reducedMotion||Boolean(systemReduced);
  const rootRef=useRef<HTMLDivElement>(null),viewportRef=useRef<HTMLDivElement>(null);
  const activeIndex=adventure.stages.findIndex(s=>s.status==='active');
  const [focused,setFocused]=useState(Math.max(0,activeIndex));
  const [size,setSize]=useState({width:300,gap:24,height:480,viewportHeight:typeof window==='undefined'?900:window.innerHeight});
  const [stage,setStage]=useState<MapStage|null>(null),[panel,setPanel]=useState<'badges'|'help'|'story'|'game'|null>(null);
  const [localLanguage,setLocalLanguage]=useState<'fil'|'en'>('fil');
  const locale=useStudentLanguage();
  const language=locale?.language??localLanguage, setLanguage=locale?.choose??setLocalLanguage;
  const en=language==='en';
  const t=(english:string,filipino:string)=>en?english:filipino;
  const avatar=avatars[student.avatar_key??''];

  const [demoListening,setDemoListening]=useState(false);
  const [backgroundReady,setBackgroundReady]=useState(true);
  const touch=useRef<number|null>(null),suppressClick=useRef(false);
  useLayoutEffect(()=>{
    function measure(){
      const root=rootRef.current,viewport=viewportRef.current;
      if(!root||!viewport)return;
      const width=viewport.clientWidth||window.innerWidth;
      const mobile=width<=700;
      const viewportHeight=Math.max(320,window.innerHeight-Math.max(0,root.getBoundingClientRect().top));
      const cardWidth=Math.round(mobile?Math.min(334,width-104):Math.min(390,Math.max(278,width*.30)));
      const cardHeight=Math.min(578,Math.max(1,viewport.clientHeight-28));
      const next={width:cardWidth,gap:mobile?18:20,height:cardHeight,viewportHeight};
      setSize(old=>Object.keys(next).every(key=>old[key as keyof typeof old]===next[key as keyof typeof next])?old:next);
    }
    measure();window.addEventListener('resize',measure);
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);
    if(viewportRef.current)observer?.observe(viewportRef.current);
    if(rootRef.current?.parentElement)observer?.observe(rootRef.current.parentElement);
    return()=>{window.removeEventListener('resize',measure);observer?.disconnect();};
  },[]);
  useEffect(()=>{setFocused(Math.max(0,activeIndex));},[activeIndex]);
  useEffect(()=>{setFocused(i=>Math.min(i,Math.max(0,adventure.stages.length-1)));},[adventure.stages.length]);
  const activeStage=adventure.stages[activeIndex];
  const currentStage=stage&&adventure.stages.find(s=>s.id===stage.id);
  const next=adventure.stages.flatMap(s=>s.steps).find(s=>s.id===adventure.current_step_id);
  const complete=adventure.stages.filter(s=>s.status==='completed').length;
  const assigned=adventure.stages.filter(stage=>stage.status!=='not-assigned');
  const allDone=academic.stages.length>0&&assigned.length>0&&complete===assigned.length;
  function focus(index:number){setFocused(Math.max(0,Math.min(adventure.stages.length-1,index)));}
  function open(selected:MapStage,index:number){
    if(suppressClick.current){suppressClick.current=false;return;}
    focus(index);
    if(selected.id==='tutorial'&&onTutorial){onTutorial();return;}
    if(openActiveStep&&selected.status==='active'&&next&&selected.steps.some(step=>step.id===next.id)){
      onStart(next);return;
    }
    setDemoListening(false);setStage(selected);
  }
  const shelf=panel==='story'||panel==='game'?panel:null;
  const shelfMissions=shelf?academic.stages.filter(item=>item.status==='active'||item.status==='completed').flatMap(mission=>{
    const activities=mission.steps.filter(step=>step.kind===shelf&&(mission.status==='active'||step.status==='completed'));
    return activities.length?[{mission,activities}]:[];
  }):[];
  const guide=language==='fil'?'Basahin ang aralin, maglaro, pakinggan at basahin ang kuwento, at makakuha ng 80% sa bawat quiz. Sunod-sunod tayo!':'Read the lessons, play the games, listen to and read the story, then earn at least 80% on every quiz. One step at a time!';
  const selectedIntro=language==='fil'?'Tapusin ang bawat gawain nang sunod-sunod. Kailangan ng 80% sa quiz at puwedeng umulit.':'Complete every activity in order. Earn at least 80% on each quiz. You can try again.';
  function previewListen(){setDemoListening(value=>!value);}
  const listenProps={text:guide,language,onPlay:preview?previewListen:undefined};
  return <LazyMotion features={domAnimation} strict><div ref={rootRef} className="lk-adventure quest-storybook-deck" data-reduced-motion={calm} data-preview={preview} data-testid="adventure-map" style={{'--quest-height':`${size.viewportHeight}px`,'--quest-card-height':`${size.height}px`,'--quest-card-width':`${size.width}px`} as React.CSSProperties}>
    <div className="quest-backdrop" aria-hidden="true">{backgroundReady?<img src="/assets/adventure/tropical-storybook-background.png" alt="" fetchPriority="high" onError={()=>setBackgroundReady(false)}/>:<Landscape/>}<span className="quest-sunbeam"/></div>
    <header className="quest-hud">
      <div className="quest-identity">
        <span className="quest-logo-animal" aria-hidden="true">{avatar||<Mascot/>}</span>
        <div className="quest-profile">
          <div className="quest-logo"><BrandWordmark/></div>
          <div className="quest-player" title={student.nickname}>
            <strong>{student.nickname}</strong>
            <span>{t('Grade','Baitang')} {student.grade_level}</span>
            <span className="quest-star-count" aria-label={`${stars} ${t('stars','bituin')}`}>★ {stars}</span>
          </div>
        </div>
      </div>
      <section className="quest-welcome">
        <h1>{allDone?t('Well done, explorer!','Ang galing mo, explorer!'):family?t('Home missions','Mga misyon sa bahay'):t('Ready to explore?','Handa na sa bagong tuklas?')}</h1>
        <span className="quest-level-count">{complete}/{assigned.length} {t('levels complete','antas ang tapos')}</span>
      </section>
      <div className="quest-language"><StudentLanguageSwitch/></div>
      <nav className="quest-action-dock" aria-label={t('Adventure shortcuts','Mga shortcut sa pakikipagsapalaran')}>
        {onTranslate&&<button type="button" className="quest-dock-button dock-translate" onClick={onTranslate}><Glyph kind="translate"/><span>{t('Translator','Tagasalin')}</span></button>}
        <button type="button" className="quest-dock-button dock-book" onClick={()=>setPanel('story')}><Glyph kind="book"/><span>{t('Stories','Kuwento')}</span></button>
        <button type="button" className="quest-dock-button dock-game" onClick={()=>setPanel('game')}><Glyph kind="game"/><span>{t('Games','Laro')}</span></button>
        <button type="button" className="quest-dock-button dock-badge" onClick={()=>setPanel('badges')}><Glyph kind="badge"/><span>{familyProgress?t('Progress','Progreso'):t('Badges','Medalya')}</span></button>
        <button type="button" className="quest-dock-button quest-teacher" aria-label={family ? t('Log out','Mag-log out') : t('Back to teacher','Bumalik sa guro')} onClick={onTeacher}><Glyph kind="back"/><span>{family ? t('Log out','Lumabas') : t('Teacher','Guro')}</span></button>
      </nav>
      {(onPhoto||onPractice||onDictionary)&&<div className="quest-learning-tools" role="group" aria-label={t('Learning tools','Mga gamit sa pag-aaral')}>
        {onPhoto&&<button type="button" className="quest-learning-tool quest-camera-tool" onClick={onPhoto} aria-haspopup="dialog">
          <Glyph kind="camera"/><span>{t('Camera & photos','Camera at larawan')}</span>
        </button>}
        {onPractice&&<button type="button" className="quest-learning-tool quest-practice-tool" onClick={onPractice} aria-haspopup="dialog">
          <Glyph kind="practice"/><span>{t('Practice translating','Magsanay magsalin')}</span>
        </button>}
        {onDictionary&&<button type="button" className="quest-learning-tool quest-dictionary-tool" onClick={onDictionary} aria-haspopup="dialog">
          <Glyph kind="dictionary"/><span>{t('Dictionary','Diksiyonaryo')}</span>
        </button>}
      </div>}
    </header>

    <main className="quest-deck-main" aria-label="Learning adventure">
      <div ref={viewportRef} className="quest-deck-viewport" role="region" aria-roledescription="carousel" aria-label="Learning levels" tabIndex={0}
        onKeyDown={event=>{if(event.key==='ArrowLeft'){event.preventDefault();focus(focused-1);}else if(event.key==='ArrowRight'){event.preventDefault();focus(focused+1);}}}
        onTouchStart={event=>{touch.current=event.touches[0]?.clientX??null;suppressClick.current=false;}}
        onTouchEnd={event=>{const end=event.changedTouches[0]?.clientX;if(touch.current!==null&&end!==undefined&&Math.abs(end-touch.current)>45){suppressClick.current=true;focus(focused+(end<touch.current?1:-1));}touch.current=null;}}>
        <m.div className="quest-deck-track" initial={false} animate={{x:-focused*(Math.round(size.width*.82)+size.gap)-size.width/2}} transition={{duration:calm?0:.32,ease:[.22,.8,.22,1]}}>
          {adventure.stages.map((selected,index)=>{
            const isFocus=focused===index;
            const pending=selected.status==='active'&&next?.status==='pending_online_scoring';
            const isNear=Math.abs(focused-index)<=1;
            const title=selected.id==='tutorial'?t('Tutorial','Gabay sa Paglaro'):selected.title;
            return <m.article key={selected.id} className={`quest-stage quest-stage-${index%5} is-${selected.status}${isFocus?' is-focused':''}${isNear?' is-near':''}`} role="group" aria-roledescription="slide" aria-label={`${t('Level','Antas')} ${index+1}`}
              aria-hidden={!isFocus||undefined}
              style={{marginRight:size.gap}}
              animate={{width:isFocus?size.width:Math.round(size.width*.82)}}
              transition={{duration:calm?0:.32,ease:[.22,.8,.22,1]}}>
              <div className="quest-card-frame" inert={!isFocus||undefined}>
                <Scene index={index} topicArt={missionTopicArt(student.grade_level, selected.title)?.src} prioritized={isFocus || isNear}/><span className="quest-card-shade"/>
                <h2 className="quest-card-title">{title}</h2>
                {selected.status==='locked'&&<span className="quest-card-lock"><Glyph kind="lock"/></span>}
                <div className="quest-card-footer">
                  {selected.id==='tutorial'?<>
                    <p className="quest-next-label">{tutorialRequired?t('Learn how to play.','Alamin kung paano maglaro.'):t('✓ Tutorial complete','✓ Tapos na ang gabay')}</p>
                    {isFocus&&<m.button type="button" className="quest-primary quest-continue" whileTap={calm?undefined:{scale:.96}} disabled={busy} onClick={()=>open(selected,index)}>{tutorialRequired?t('Start tutorial','Simulan ang tutorial'):t('Revisit tutorial','Balikan ang gabay')} <span aria-hidden="true">›</span></m.button>}
                  </>:selected.status==='not-assigned'?<span className="quest-stage-state">{t('Not assigned','Hindi nakatalaga')}</span>:selected.status==='completed'?<>
                    <Stars stage={selected} language={language}/>
                    {isFocus&&<m.button type="button" className="quest-primary quest-continue" whileTap={calm?undefined:{scale:.96}} onClick={()=>open(selected,index)}>{t('Revisit mission','Balikan ang misyon')} <span aria-hidden="true">›</span></m.button>}
                  </>:selected.status==='locked'?<>
                    <span className="quest-stage-state">{t('Locked','Naka-lock')}</span>
                    {isFocus&&<p className="quest-next-label">{t('Finish the previous mission first.','Tapusin muna ang naunang misyon.')}</p>}
                  </>:<>
                    <div className="quest-card-progress"><span>{selected.completed}/{selected.total} {t('activities done','gawain ang tapos')}</span><strong>{missionPercent(selected)}%</strong></div>
                    <progress value={selected.completed} max={Math.max(1,selected.total)} aria-label={t('Mission progress','Progreso ng misyon')}/>
                    <p className="quest-next-label">{next?.status==='needs_review'?t('Ask your teacher for help','Patulong muna sa guro'):pending?t('Awaiting online score','Hinihintay ang online score'):next?missionActivity(next)[language]:t('Open your mission','Buksan ang misyon')}</p>
                    {isFocus&&<m.button type="button" className="quest-primary quest-continue" whileTap={calm?undefined:{scale:.96}} disabled={busy||pending} onClick={()=>open(selected,index)}>{t('Continue','Magpatuloy')} <span aria-hidden="true">›</span></m.button>}
                  </>}
                </div>
              </div>
              {!isFocus&&isNear&&<button type="button" className="quest-card-peek" tabIndex={-1} aria-hidden="true" onMouseDown={event=>event.preventDefault()} onClick={()=>focus(index)}/>}
            </m.article>;
          })}
        </m.div>
        <button type="button" className="quest-carousel-arrow arrow-previous" aria-label="Previous level card" disabled={focused===0} onClick={()=>focus(focused-1)}>‹</button><button type="button" className="quest-carousel-arrow arrow-next" aria-label="Next level card" disabled={focused>=adventure.stages.length-1} onClick={()=>focus(focused+1)}>›</button>
      </div>
      <div className="quest-map-notice" aria-live="polite">
        {error&&<div className="quest-message is-error" role="alert">{error}{onRefresh&&<button type="button" onClick={onRefresh} disabled={busy}>{t('Try again','Subukan muli')}</button>}</div>}
        {!academic.stages.length&&!tutorialRequired&&<div className="quest-message">{t('No missions yet. Ask your teacher for help.','Wala pang misyon. Patulong muna sa guro.')}</div>}
      </div>
    </main>

    <footer className="quest-footer">
      <div className={`quest-connection is-${connection}`} role="status"><Glyph kind="database"/><span>{family && connection==='online' ? t('Learning progress saved online','Online · naka-save ang progreso') : connectionLabels[connection][language]}</span></div>
      <div className="quest-pagination-area">
        <nav className="quest-pagination" aria-label="Adventure level pages">
          {adventure.stages.map((selected,index)=><button type="button" key={selected.id} className={index===focused?'is-current':''}
            aria-label={`Focus Level ${index+1}: ${selected.title}`} aria-current={focused===index?'step':undefined} onClick={()=>focus(index)}>
            <span>{index+1}</span>{selected.status==='completed'&&<small aria-label="Completed">✓</small>}
          </button>)}
        </nav>
        {preview&&<details className="quest-preview-options"><summary>Design preview · fictional student</summary><div>{previewControls}</div></details>}
      </div>
      <button type="button" className="quest-guide-button" onClick={()=>{setDemoListening(false);setPanel('help');}}><Glyph kind="help"/><span>{t('Guide','Gabay')}</span></button>
    </footer>

    {currentStage&&<Modal title={currentStage.title} onClose={()=>setStage(null)}>
      <div className="quest-drawer">
        <div className="mission-trail-intro">
          <div className="quest-language-toggle" role="group" aria-label="Activity instructions language">
            <button type="button" aria-pressed={language==='fil'} onClick={()=>{setLanguage('fil');setDemoListening(false);}}>Filipino</button>
            <button type="button" aria-pressed={language==='en'} onClick={()=>{setLanguage('en');setDemoListening(false);}}>English</button>
          </div>
          <p lang={language}>{selectedIntro}</p>
          <ListenButton text={selectedIntro} language={language} onPlay={preview?previewListen:undefined}>{preview?'Listen preview':'Pakinggan / Listen'}</ListenButton>
          {preview&&demoListening&&<div className="quest-audio-preview" role="status">Demo audio preview</div>}
        </div>
        <MissionTrail mission={currentStage} currentId={adventure.current_step_id} language={language} busy={busy}
          onStart={item=>{setStage(null);onStart(item);}}/>
      </div>
    </Modal>}
    {shelf&&<Modal title={shelf==='story'?t('Stories','Mga kuwento'):t('Games','Mga laro')} onClose={()=>setPanel(null)}>
      <div className="quest-drawer quest-activity-shelf">
        {tutorialRequired?<div className="quest-shelf-intro">
          <p>{shelf==='story'?t('Finish the tutorial to open your mission stories.','Tapusin ang gabay para mabuksan ang mga kuwento.'):t('Finish the tutorial to open your mission games.','Tapusin ang gabay para mabuksan ang mga laro.')}</p>
          {onTutorial&&<button type="button" className="quest-primary" onClick={()=>{setPanel(null);onTutorial();}}>{t('Start tutorial','Simulan ang tutorial')}</button>}
        </div>:!shelfMissions.length?<p>{t('Keep going on the map to unlock these activities.','Magpatuloy sa mapa para mabuksan ang mga gawaing ito.')}</p>:
          shelfMissions.map(({mission,activities})=><section key={mission.id}>
            <h3>{mission.title}</h3>
            <ul>{activities.map(activity=>{
              const current=activity.id===adventure.current_step_id&&activity.status!=='locked'&&activity.status!=='pending_online_scoring';
              const replay=activity.status==='completed'&&onReplay;
              return <li key={activity.id}>
                <span><small>{missionActivity(activity)[language]}</small><strong>{activity.title}</strong></span>
                {current||replay?<button type="button" className="quest-primary" disabled={busy}
                  onClick={()=>{setPanel(null);if(current)onStart(activity);else if(replay)replay(activity,mission);}}>
                  {current?t('Start','Simulan'):t('Practice','Magsanay')}
                </button>:<span className="quest-shelf-lock">{activity.status==='completed'?t('Done','Tapos'):t('Locked','Naka-lock')}</span>}
              </li>;
            })}</ul>
          </section>)}
      </div>
    </Modal>}
    {panel==='badges'&&<Modal title={familyProgress?t('Learning progress','Progreso sa pag-aaral'):t('Badges and discoveries','Mga medalya at natuklasan')} onClose={()=>setPanel(null)} wide><div className="quest-drawer">{familyProgress}<StudentRewards rewards={rewards} language={language} family={family}/>{translationMedals}</div></Modal>}
    {panel==='help'&&<Modal title={t('Adventure guide','Gabay sa pakikipagsapalaran')} onClose={()=>{stopSpeech();setPanel(null);}}>
      <div className="quest-drawer">
        <div className="quest-language-toggle" role="group" aria-label={t('Guide language','Wika ng gabay')}>
          <button type="button" aria-pressed={!en} onClick={()=>setLanguage('fil')}>Filipino</button>
          <button type="button" aria-pressed={en} onClick={()=>setLanguage('en')}>English</button>
        </div>
        <p lang={language}>{guide}</p>
        <ListenButton {...listenProps}>{preview?'Listen preview':t('Listen','Pakinggan')}</ListenButton>
        {preview&&demoListening&&<div className="quest-audio-preview" role="status"><span aria-hidden="true">▂ ▅ ▃ ▇ ▄ ▆ ▂</span>Demo audio preview</div>}
        <ol>
          <li>{t('Tap “Continue”.','Pindutin ang “Magpatuloy”.')}</li>
          <li>{t('Finish the current activity before moving on.','Tapusin ang kasalukuyang gawain bago ang susunod.')}</li>
          <li>{t('Read the story as you listen to the original and its translation.','Basahin ang kuwento habang pinapakinggan ang orihinal at ang salin.')}</li>
          <li>{t('Try again or ask your teacher if you need help.','Kung nahirapan, puwedeng umulit o magpatulong sa guro.')}</li>
        </ol>
        <ReadingGuideExample language={language}/>
      </div>
    </Modal>}
  </div></LazyMotion>;
}
