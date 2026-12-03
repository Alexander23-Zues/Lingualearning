import { uiText, useUiLanguage } from "./i18n";
import { LessonArt } from "./lesson-art";
import { LessonSource } from './lesson-source';
import { WordGarden, supportsWordGarden } from './word-garden';
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useApp } from "./context";
import {
  avatars,
  materialTitle,
  materialKindMatches,
  safeWebUrl,
  errorText,
  download,
  worksheetHtml,
  learningShelf,
} from "./domain";
import {
  Badge,
  Button,
  Empty,
  Icon,
  Loading,
  Modal,
  Notice,
  Select,
  useAction,
} from "./ui";
import { ReadingPractice, Translator } from "./tools";
import { AnimalScene, cartoonFriends, FriendArt } from "./art";
import { stopSpeech, useSpeechState } from './speech';
import { ListenButton } from './listen-button';
import { StudentAdventure } from './adventure/StudentAdventure';
import { DetectiveScore, MeaningDetective } from './adventure/MeaningDetective';
import { exploreChallenge, MissionLesson, MissionWordMatch } from './adventure/MissionActivities';
import { missionGamePairs } from './adventure/mission-game-pairs';
import { MissionProgress, missionActivity } from './adventure/MissionTrail';
import { MissionStoryScene } from './adventure/MissionStoryScene';
import { missionArt, missionTopicArt, WordPicture } from './adventure/mission-art';
import { PictureHunt, pictureReadingRounds } from './adventure/PictureHunt';

export function MaterialReader({
  material,
  onClose,
  onComplete,
  student = false,
  offlinePractice = false,
  initialLanguage,
  initialGameMode = 'matching',
  guidedStep,
  guidedMission,
  distinctGameRounds = false,
  lessonWords = [],
  onNext,
  onRetry,
  onTranslateQuestion,
  storyMaterials,
  embedded = false,
  moduleReview = false,
  homeLearning = false,
  replay = false,
}) {
  const interfaceLanguage=useUiLanguage();
  const collectionApp = useApp();
  const [gameMode, setGameMode] = useState(initialGameMode);
  const [practice, setPractice] = useState(false);
  const [visited, setVisited] = useState(() => new Set([0]));
  const [solvedPages, setSolvedPages] = useState(() => new Set());
  const speech = useSpeechState();
  const [page, setPage] = useState(0),
    [answers, setAnswers] = useState({}),
    [result, setResult] = useState(null),
    [lang, setLang] = useState(
      (embedded && student && material.kind === "lesson" ? interfaceLanguage : initialLanguage) ||
        (document.documentElement.lang === "fil" ? "fil" : "both"),
    ),
    action = useAction();
  const [submissionId] = useState(() => crypto.randomUUID());
  const readerRef = useRef(null);
  const resultRef = useRef(null);
  useEffect(()=>{
    if(embedded && student && material.kind==='lesson')setLang(interfaceLanguage);
  },[embedded,student,material.kind,interfaceLanguage]);
  useEffect(()=>{
    if(replay || !collectionApp?.repository.collection || !Object.keys(answers).length)return;
    void collectionApp.repository.captureDraft({id:'activity-'+submissionId,kind:'activity_answers',title:material.title,material_id:material.id,material_version:material.version,child_id:student?collectionApp.child?.child?.id:null,preview:!student,answers},student?collectionApp.child?.token:null).catch(()=>{});
  },[answers,submissionId,replay]);
  useEffect(() => {
    setVisited(previous => new Set([...previous, page]));
    const scrollContainer = readerRef.current?.querySelector('[data-mission-scroll]') ?? readerRef.current?.closest('dialog');
    if (scrollContainer) scrollContainer.scrollTop = 0;
    if (embedded && readerRef.current?.getBoundingClientRect().top < 0)
      readerRef.current.scrollIntoView?.({block:'start',behavior:'instant'});
    stopSpeech();
  }, [page, lang, practice, embedded]);
  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);
  const body = material.body || {},
    questions = body.questions || [],
    pages = body.pages?.length
      ? body.pages
      : [{ english: body.english, filipino: body.filipino }],
    materialPairs = body.pairs || [],
    pairs = material.kind === 'game' && distinctGameRounds
      ? missionGamePairs(materialPairs, guidedMission?.steps, guidedStep) : materialPairs;
  const quiz = material.kind === "quiz",
    game = material.kind === "game";
  const teacherModule = moduleReview && !student && !embedded && !offlinePractice;
  const missionStory = embedded && material.kind === 'story';
  const guidedLesson=Boolean(guidedStep&&material.kind==='lesson');
  const detective=quiz&&body.meaning_detective;
  const story=detective&&(storyMaterials||(!student?collectionApp?.data?.materials:[])||[]).find(item=>
    item.kind==='story'&&item.id===detective.story_id&&item.version===detective.story_version&&item.grade_level===material.grade_level);
  const picturedActivity = embedded && student && (guidedLesson || material.kind === 'story');
  const illustration = picturedActivity
    ? missionTopicArt(material.grade_level, body.unit_title, interfaceLanguage) ??
      missionTopicArt(material.grade_level, guidedMission?.title, interfaceLanguage) ??
      (guidedLesson ? {src:missionArt(page === 0 ? 'explore' : 'notebook'),alt:''} : undefined)
    : undefined;
  const storyRounds = missionStory && student && guidedStep && !homeLearning
    ? pictureReadingRounds(pages, illustration, interfaceLanguage, body.mission_starter && !material.owner_id) : null;
  const currentRound = storyRounds?.[page];
  const current = quiz ? questions[page] : currentRound?.passage ?? pages[page];
  const quizInFilipino = embedded && interfaceLanguage==='fil' && Boolean(current?.prompt_fil);
  const questionText = quizInFilipino ? current.prompt_fil : current?.prompt;
  const count = quiz ? questions.length : game ? 1 : storyRounds?.length ?? pages.length;
  const lessonLanguage = embedded && guidedLesson && student
    ? current?.[interfaceLanguage === 'fil' ? 'filipino' : 'english']?.trim() ? interfaceLanguage
      : interfaceLanguage === 'fil' ? 'en' : 'fil'
    : lang;
  let challenge=null;
  if(embedded && guidedLesson && student){
    const earlierAnswers=[];
    for(let index=0;index<=page;index++){
      challenge=exploreChallenge(pages[index],lessonLanguage,lessonWords,index,material.grade_level,
        earlierAnswers,body.unit_title);
      if(challenge)earlierAnswers.push(challenge.answer);
    }
  }
  const challengePending = Boolean((currentRound || challenge) && !replay && !solvedPages.has(page));
  const challengeReminder = currentRound
    ? interfaceLanguage === 'fil' ? 'Tapusin ang Hanapin sa Larawan para magpatuloy.' : 'Finish the picture hunt to continue.'
    : interfaceLanguage === 'fil' ? 'Tapusin ang laro sa aralin para magpatuloy.' : 'Finish the lesson game to continue.';
  const solvePage = () => setSolvedPages(previous => new Set([...previous, page]));
  const complete = quiz
    ? questions.length > 0 && questions.every((q) => answers[q.id])
    : game
      ? pairs.length > 0 && pairs.every((p) => answers[p.en] === p.fil)
      : page === count - 1 && !challengePending && (!guidedStep || visited.size === count);
  useEffect(
    () => () => {
      stopSpeech();
    },
    [],
  );
  async function finish() {
    await action.run(async () => {
      if (!complete) throw new Error("Finish every part before submitting.");
      const value = onComplete
        // Extra story rounds belong to the reader. Record the published pages
        // so existing classroom and offline mission saves still use their assigned version.
        ? await onComplete(guidedStep && !quiz && !game ? {...answers, _visited_pages:[...visited].filter(index => index < pages.length)} : answers, submissionId)
        : { preview: true };
      setResult(value);
    });
  }
  const nextPage=page<count-1;
  const questionUnanswered=embedded&&quiz&&!answers[current?.id];
  const challengeBlocksNext=nextPage&&challengePending;
  const finishHintId = useId();
  const showFinishHint = student && !result && !nextPage && !complete;
  const missingQuestions = quiz ? questions.flatMap((q, i) => answers[q.id] ? [] : [i]) : [];
  const missingPages = guidedStep && !quiz && !game
    ? pages.flatMap((_, i) => visited.has(i) ? [] : [i]) : [];
  const missingWords = game ? pairs.filter(pair => answers[pair.en] !== pair.fil) : [];
  const wordReminder = missingWords.length > 0 ? uiText(gameMode === 'word-builder' && supportsWordGarden(pairs)
    ? 'Build these words next' : 'Find the matches for these words') + ' — ' + missingWords.map(pair => pair.en).join(', ') : '';
  const currentReminder = challengePending ? challengeReminder : wordReminder;
  const finalAction=quiz?uiText('Check my answers'):uiText('Finish activity');
  const waiting=result?.queued||result?.assessment_type==='pending_online_scoring';
  const continuing=onNext&&!waiting&&(replay||result?.adventure_passed===true);
  const showScore=quiz&&!waiting&&Number.isInteger(result?.correct_count)&&Number.isInteger(result?.total_count)&&result.total_count>0;
  const checkedQuestions=showScore&&Array.isArray(result.question_responses)
    ? new Map(result.question_responses.filter(item=>typeof item.correct==='boolean').map(item=>[item.question_id,item.correct]))
    : null;
  const retry=guidedStep&&result?.adventure_passed===false&&!waiting;
  const finishHint = showFinishHint && (embedded && currentReminder && !missingQuestions.length && !missingPages.length
    ? <p className="notice mission-finish-hint mission-brief-hint" id={finishHintId}>{currentReminder}</p>
    : (
    <section className={embedded ? 'notice mission-finish-hint' : 'notice'} aria-labelledby={finishHintId}>
      <strong id={finishHintId}>{uiText('Before you finish')}</strong>
      <div aria-live="polite">
        {missingQuestions.map(i => <Button key={i} type="button" variant="secondary" onClick={() => {
          setPage(i);
          requestAnimationFrame(() => readerRef.current?.querySelector('.answer-options button')?.focus());
        }}>{uiText('Answer question {0}', [i + 1])}</Button>)}
        {missingPages.map(i => <Button key={i} type="button" variant="secondary" onClick={() => setPage(i)}>
          {uiText('Read page {0}', [i + 1])}
        </Button>)}
        {challengePending && <p>{challengeReminder}</p>}
        {wordReminder && <p>{wordReminder}</p>}
        {count === 0 || (game && !pairs.length) ? <p>{uiText('This activity has no items yet. Ask your teacher for help.')}</p> : null}
      </div>
    </section>
  ));
  const readerNavigation = count > 1 && !embedded && (
    <nav className="reader-navigation" aria-label={uiText("Material pages")}>
      <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>{uiText("Previous")}</Button>
      <span aria-live="polite">{page + 1} / {count}</span>
      <Button variant="secondary" disabled={page === count - 1} onClick={() => setPage(page + 1)}>{uiText("Next")}</Button>
    </nav>
  );
  const readerContent = (
      <>
        {guidedMission&&!embedded&&<section className="reader-mission" aria-label={uiText('Current mission')}>
          <div className="reader-mission-title"><span aria-hidden="true">{missionActivity(guidedStep).icon}</span><strong>{guidedMission.title}</strong></div>
          <MissionProgress mission={guidedMission} language={lang==='fil'?'fil':'en'}/>
        </section>}
        {!student && quiz && !teacherModule && (
          <Button
            variant="secondary"
            icon="download"
            onClick={() =>
              download(
                `${material.title}-worksheet.html`,
                worksheetHtml(material),
                "text/html",
              )
            }
          >{uiText("Download worksheet")}</Button>
        )}
        {teacherModule ? <header className="teaching-module-intro">
          <div className="teaching-module-details">
            <span>{uiText("Grade {0}", [material.grade_level])}</span>
            <span>{uiText(material.kind)}</span>
            <span>{uiText("Version {0}", [material.version || 1])}</span>
            <span>{uiText("Educator preview · no student grade")}</span>
          </div>
          {material.summary && <p>{material.summary}</p>}
          {quiz && <Button variant="secondary" icon="download" onClick={() =>
            download(`${material.title}-worksheet.html`, worksheetHtml(material), "text/html")
          }>{uiText("Download worksheet")}</Button>}
        </header> : <div className={`reader-meta ${game ? 'game-reader-meta' : ''}`}>
          {game ? <small>{uiText("Grade ")}{material.grade_level}{offlinePractice ? uiText(' · Offline practice') : !student && uiText(' · Educator preview · no student grade')}</small> : <>
          <Badge>{uiText("Grade ")}{material.grade_level}</Badge>
          <Badge>{material.kind}</Badge>
          {offlinePractice ? <Badge>{uiText("Offline practice")}</Badge> : !student && <Badge>{uiText("Educator preview · no student grade")}</Badge>}
          </>}
        </div>}
        {!student && !practice && <LessonSource material={material} offline={offlinePractice}/>}
        {!result && (
          <>
            {teacherModule && readerNavigation}
            {game && !guidedStep && supportsWordGarden(pairs) && <div className="game-mode-picker" role="group" aria-label={uiText("Game mode")}>
              <span>{uiText(teacherModule ? "Activity format" : "Play your way")}</span>
              <button type="button" aria-pressed={gameMode === 'matching'} onClick={() => {if(gameMode !== 'matching'){setGameMode('matching');setAnswers({});}}}>{uiText("Match words")}</button>
              <button type="button" aria-pressed={gameMode === 'word-builder'} onClick={() => {if(gameMode !== 'word-builder'){setGameMode('word-builder');setAnswers({});}}}>{uiText("Word Garden")}</button>
            </div>}
            {game && !guidedStep && supportsWordGarden(pairs) && <p className="game-mode-note">{uiText("Changing game mode starts a fresh round.")}</p>}
            {quiz ? (
              <section className="quiz-question">
                {!embedded&&<span className="eyebrow">{uiText("QUESTION ")}{page + 1}{uiText(" OF ")}{count}</span>}
                {embedded&&<div className="day-question">
                  <div>{uiText('Question {0} of {1}',[page+1,count])}<div aria-hidden="true">{questions.map((q,i)=><i key={q.id} data-current={i===page} data-done={Boolean(answers[q.id])}/>)}</div></div>
                  <div className="day-question-tools">
                    <ListenButton text={questionText} language={quizInFilipino?'fil':'en'}
                      aria-label={interfaceLanguage==='fil'?'Pakinggan ang tanong':'Listen to the question'}>{uiText('Listen')}</ListenButton>
                    {onTranslateQuestion&&interfaceLanguage==='fil'&&!quizInFilipino&&questionText?.length<=300&&
                      <Button type="button" variant="secondary" onClick={()=>onTranslateQuestion(questionText)}>Isalin ang tanong</Button>}
                  </div>
                </div>}
                <div className="mission-question-intro">
                  <h2 lang={quizInFilipino?'fil':undefined}>{questionText}</h2>
                  {embedded && current && (current.picture_word
                    ? <WordPicture word={current.picture_word} language={interfaceLanguage} className="mission-quiz-picture"/>
                    : page === 0 && <img className="mission-quiz-picture mission-quiz-cover" src={missionArt('quiz')} alt="" width={600} height={400}/>)}
                </div>
                {story&&detective.skills?.[current?.id]&&<MeaningDetective key={current.id} skill={detective.skills[current.id]} story={story}/>}
                <div className="answer-options">
                  {current?.options.map((o, i) => {
                    const letter=String.fromCharCode(65+i);
                    const optionInFilipino=embedded&&interfaceLanguage==='fil'&&Boolean(o.text_fil);
                    const optionText=optionInFilipino?o.text_fil:o.text;
                    return (
                    <button
                      key={o.id}
                      data-correct={embedded && collectionApp?.repository.preview && answers[current.id]===o.id && o.id===current.correct_option_id || undefined}
                      className={answers[current.id] === o.id ? "selected" : ""}
                      aria-label={`${letter}. ${optionText}`}
                      aria-pressed={answers[current.id] === o.id}
                      onClick={() =>
                        setAnswers({ ...answers, [current.id]: o.id })
                      }
                    >
                      <span className="answer-letter" aria-hidden="true">{letter}</span>
                      <span className="answer-text" lang={optionInFilipino?'fil':undefined}>{optionText}</span>
                      {embedded&&answers[current.id]===o.id&&<small className="mission-answer-selected" aria-hidden="true">{uiText('Selected')}</small>}
                    </button>
                    );
                  })}
                </div>
                {embedded && collectionApp?.repository.preview && answers[current?.id] && answers[current.id]===current.correct_option_id && <p className="day-cheer" role="status">✓ {interfaceLanguage==='fil'?'Tama!':'Correct!'} {count-page===2&&interfaceLanguage==='fil'?'Isa na lang para matapos ang pagsusulit!':''}</p>}
              </section>
            ) : game && gameMode === 'word-builder' && supportsWordGarden(pairs) ? (
              <WordGarden pairs={pairs} answers={answers} review={teacherModule} onSolve={pair => setAnswers(previous => ({...previous, [pair.en]: pair.fil}))} />
            ) : game && guidedStep && pairs.length ? (
              <MissionWordMatch pairs={pairs} answerLanguage={pairs !== materialPairs ? 'en' : 'fil'} answers={answers} onSolve={pair=>setAnswers(previous=>({...previous,[pair.en]:pair.fil}))}/>
            ) : game ? (
              <section>
                {teacherModule ? <h2>{uiText("Matching activity")}</h2> : <span className="eyebrow">{uiText("LET'S FIND A MATCH")}</span>}
                {teacherModule ? <p>{uiText("Which Filipino word belongs with each English word?")}</p> : <h2>{uiText("Which Filipino word belongs with each English word?")}</h2>}
                <div className="matching">
                  {pairs.map((pair, i) => (
                    <div key={i}>
                      <strong>{pair.en}</strong>
                      <Select
                        label={uiText("Match for {0}", [pair.en])}
                        value={answers[pair.en] || ""}
                        onChange={(e) =>
                          setAnswers({ ...answers, [pair.en]: e.target.value })
                        }
                        values={[
                          ["", "Choose a word"],
                          ...pairs.map((p) => [p.fil, p.fil]),
                        ]}
                      />
                      {answers[pair.en] === pair.fil ? (
                        <span aria-label={uiText("Correct match")}>✓</span>
                      ) : (
                        answers[pair.en] && <small>{uiText("Try another word 🌱")}</small>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            ) : pairs.length ? (
              <section className="word-pairs">
                {pairs.map((p, i) => (
                  <article key={i}>
                    <strong lang="en">{p.en}</strong>
                    <span lang="fil">{p.fil}</span>
                    {!offlinePractice && <div className="actions">
                      <ListenButton text={p.en} language="en" aria-label={uiText("Listen in English to {0}", [p.en])}>{uiText("English")}</ListenButton>
                      <ListenButton text={p.fil} language="fil" aria-label={uiText("Listen in Tagalog to {0}", [p.fil])}>{uiText("Tagalog")}</ListenButton>
                    </div>}
                  </article>
                ))}
              </section>
            ) : guidedLesson ? (
              <MissionLesson key={page} material={material} current={current} page={page} count={count} language={challenge ? lessonLanguage : lang} onLanguage={setLang}
                words={embedded?[]:lessonWords} illustration={illustration} embedded={embedded}
                challenge={challenge} solved={solvedPages.has(page)} onSolve={solvePage} interfaceLanguage={interfaceLanguage}/>
            ) : (
              <section className={missionStory?`story-page mission-story-bento${replay?' is-replay':''}`:'story-page'} data-language={teacherModule ? lang : undefined}>
                {teacherModule && !practice && <h2 className="teaching-module-section-title">
                  {current?.title || uiText(material.kind === "story" ? "Story passage {0}" : "Lesson section {0}", [page + 1])}
                </h2>}
                {missionStory&&<MissionStoryScene key={page} page={current} pairs={lessonWords} language={interfaceLanguage}
                  replay={replay} artwork={illustration} picture={currentRound ? <PictureHunt hunt={currentRound.hunt} artwork={currentRound.artwork}
                    language={interfaceLanguage} found={Number(solvedPages.has(page))} onFind={solvePage}/> : undefined}/>}
                {material.kind === "story" && !guidedStep && <div className="story-reader-tools">
                  <Select label={uiText("Reading language")} value={lang} onChange={e => setLang(e.target.value)}
                    values={[...(!practice ? [["both", "English + Filipino"]] : []), ["en", "English"], ["fil", "Filipino"]]} />
                  {!student && !offlinePractice && !teacherModule && <Button variant="secondary" icon={practice ? "back" : "mic"} aria-expanded={practice} onClick={() => {if (!practice && lang === "both") setLang("en"); setPractice(!practice);}}>
                    <span className={practice ? "practice-back-label" : undefined}>{uiText(practice ? "Close reading practice" : "Practice reading this story")}</span>
                  </Button>}
                </div>}
                {!practice && !missionStory && !teacherModule && <div className="story-art">
                  {material.kind === "lesson" ? (
                    <LessonArt material={material} pageIndex={page} scene={current?.scene} />
                  ) : (
                  <AnimalScene
                    scene={current?.scene ?? body.cover_scene ?? page}
                    label={
                      current?.illustration ||
                      uiText("Animal friends learning together")
                    }
                  />
                  )}
                </div>}
                {!offlinePractice && !(material.kind === "story" && practice) &&
                  (["loading", "playing"].includes(speech.status) || speech.error) && <div className="actions" aria-live="polite">
                  {speech.status === "loading" && <span role="status">{uiText("Preparing audio…")}</span>}
                  {speech.status === "playing" && <span role="status">{uiText("Reading aloud…")}</span>}
                  {["loading", "playing"].includes(speech.status) && <Button variant="secondary" onClick={stopSpeech}>{uiText("Stop reading")}</Button>}
                  {speech.error && <Notice error>{uiText(speech.error)}</Notice>}
                </div>}
                {material.kind !== "story" && <Select
                  label={uiText("Reading language")}
                  value={lang}
                  onChange={(e) => setLang(e.target.value)}
                  values={["both", ["en", "English"], ["fil", "Filipino"]]}
                />}
                <div className={teacherModule ? "teaching-module-passages" : undefined} style={teacherModule ? undefined : {display:"contents"}}>
                {!practice && !missionStory && lang !== "fil" && (
                  <div className="bilingual">
                    <span className="eyebrow">{uiText("ENGLISH")}</span>
                    <p>{current?.english}</p>
                    {current?.english && !offlinePractice && (
                      <ListenButton text={current.english} language="en">{uiText("Listen")}</ListenButton>
                    )}
                  </div>
                )}
                {!practice && !missionStory && lang !== "en" && (
                  <div className="bilingual filipino">
                    <span className="eyebrow">{uiText("FILIPINO")}</span>
                    <p>{current?.filipino}</p>
                    {current?.filipino && !offlinePractice && (
                      <ListenButton text={current.filipino} language="fil">{uiText("Listen")}</ListenButton>
                    )}
                  </div>
                )}
                </div>
                {practice && !student && !offlinePractice && <div className="story-practice">
                  <ReadingPractice
                    key={[material.id, page, lang].join(":")}
                    embedded materialId={material.id} materialVersion={material.version} pageIndex={page}
                    passage={(lang === "fil" ? current?.filipino : current?.english) || ""}
                    language={lang === "fil" ? "fil" : "en"}
                  />
                </div>}

                {!practice && !offlinePractice && safeWebUrl(body.pronunciation_url) && (
                  <audio
                    controls
                    src={body.pronunciation_url}
                    aria-label={uiText("Recorded pronunciation")}
                  />
                )}
              </section>
            )}
            {!teacherModule && readerNavigation}
            {action.error && <Notice error>{action.error}</Notice>}
            {!embedded && finishHint}
            {!embedded && <div className="modal-actions">
              <Button variant="secondary" onClick={onClose}>{uiText("Close")}</Button>
              <Button disabled={!complete || action.busy} onClick={finish} aria-describedby={showFinishHint?finishHintId:undefined}>
                {action.busy
                  ? uiText("Saving…")
                  : offlinePractice
                    ? uiText("Finish practice")
                    : student
                    ? uiText("Finish activity")
                    : uiText("Finish preview")}
              </Button>
            </div>}
          </>
        )}
        {result && (
          <div className={embedded?'celebration mission-step-result':teacherModule?'teaching-module-receipt':'celebration'} data-result={embedded?(waiting?'pending':retry?'retry':'complete'):undefined}>
            {embedded?<div className="mission-result-medal" aria-hidden="true">{waiting?'◷':retry?'↻':'✓'}</div>:
              !teacherModule && <span>{result.queued ? "🌱" : "🌟"}</span>}
            <h2 ref={resultRef} tabIndex={-1}>
              {offlinePractice ? uiText("Practice complete") : result.preview
                ? replay ? 'Pagsasanay tapos na!' : uiText("Preview complete")
                : result.assessment_type==='pending_online_scoring'
                  ? uiText('Answers saved · Awaiting online scoring')
                : result.queued
                  ? uiText("Saved for later")
                  : guidedStep && result.adventure_passed === false
                    ? (interfaceLanguage==='fil'?'Naitala ang quiz. Subukan ulit!':'Quiz saved. Try again!')
                    : uiText("You did it!")}
            </h2>
            {embedded&&showScore&&<div className="mission-verified-score">
              <strong>{result.correct_count} / {result.total_count}</strong><span>{uiText('Correct answers')}</span>
            </div>}
            {embedded&&checkedQuestions?.size>0&&<ol className="mission-quiz-feedback"
              aria-label={interfaceLanguage==='fil'?'Resulta ng bawat tanong':'Results by question'}>
              {questions.map((question,index)=>{
                const correct=checkedQuestions.get(question.id);
                if(correct===undefined)return null;
                return <li key={question.id} data-correct={correct}>
                  <strong>{uiText('Question {0}',[index+1])}</strong>
                  <span>{correct?(interfaceLanguage==='fil'?'✓ Tama':'✓ Correct'):(interfaceLanguage==='fil'?'Subukan ulit':'Try this one again')}</span>
                </li>;
              })}
            </ol>}
            <p>
              {offlinePractice ? uiText("Open another activity to keep learning.") : result.preview
                ? replay ? (onNext ? 'Handa ka na sa susunod na gawain.' : 'Bumalik sa mapa para magpatuloy.') : uiText("This preview did not create a student grade.")
                : result.queued
                  ? uiText("Connect to the internet and reopen this profile to sync your activity.")
                  : result.assessment_type==='pending_online_scoring' ? uiText('Your answers are saved on this laptop. An educator can export and transfer them online for scoring.')
                  : !['quiz','game'].includes(material.kind) ? uiText('Activity completed · {0} stars earned',[result.stars])
                  : embedded&&showScore?uiText('{0} stars earned',[result.stars||0])
                  : uiText("{0} of {1} correct · {2} stars earned", [result.correct_count, result.total_count, result.stars])}
            </p>
            {quiz&&student&&!replay&&<DetectiveScore checks={result.meaning_detective}/>}
            {retry&&<p lang="fil">Kailangan ng 80% para magpatuloy. Nai-save ang sagot mo.</p>}
            <div className="mission-result-actions">
              {retry?<Button className={embedded?'mission-step-forward':undefined} onClick={onRetry}>{uiText('Try the quiz again')} ↻</Button>:
                continuing&&<Button className={embedded?'mission-step-forward':undefined} onClick={onNext}>{uiText('Next activity')} →</Button>}
              {!embedded||(!continuing&&!retry)?<Button variant={continuing||retry?'secondary':undefined} onClick={onClose}>{guidedStep ? uiText('Back to map') : uiText("Keep exploring")}</Button>:null}
            </div>
          </div>
        )}
      </>
  );
  const reader = (
    <div className={`reader${practice ? " story-practice-mode" : ""}${embedded ? " mission-reader" : ""}${teacherModule ? " teaching-module" : ""}`} ref={readerRef}>
      {embedded ? <div className="mission-reader-scroll" data-mission-scroll>{readerContent}</div> : readerContent}
      {embedded && !result && <>
        {finishHint}
        <footer className="mission-activity-controls">
          {page>0&&<button type="button" className="mission-step-back" onClick={()=>setPage(page-1)} disabled={action.busy}>
            <span aria-hidden="true">‹</span> <span className="mission-back-label">{uiText("Previous")}</span>
          </button>}
          {count>1&&<span className="mission-page-counter">{quiz?uiText('Question {0} of {1}',[page+1,count])
            :guidedLesson?uiText('Slide {0} of {1}',[page+1,count]):`${page+1} / ${count}`}</span>}
          <button type="button" className="mission-step-forward"
            aria-describedby={showFinishHint||challengeBlocksNext?finishHintId:questionUnanswered?'mission-answer-hint':undefined}
            disabled={action.busy||(nextPage?questionUnanswered||challengeBlocksNext:!complete)}
            onClick={nextPage?()=>setPage(page+1):finish}>
            {action.busy?uiText('Saving…'):nextPage?uiText(quiz?'Next question':guidedLesson?'Next slide':'Next page'):finalAction}
            <span aria-hidden="true">{nextPage?'›':'✓'}</span>
          </button>
          {questionUnanswered&&<small id="mission-answer-hint">{uiText('Tap an answer to continue.')}</small>}
          {challengeBlocksNext&&<small className="mission-challenge-hint" id={finishHintId}>{challengeReminder}</small>}
        </footer>
      </>}
    </div>
  );
  return embedded?reader:<Modal title={materialTitle(material)} onClose={onClose} wide className={teacherModule ? "teaching-module-dialog" : ""}>{reader}</Modal>;
}
export function StudentPage() {
  return <StudentAdventure Reader={MaterialReader}/>;
}
