import {splitReadingText} from './reading-parts';
import {ModelEvidence} from './backup-transfer';
import { uiText, useUiLanguage } from "./i18n";
import { stopSpeech, useSpeechState } from "./speech";
import { ListenButton } from "./listen-button";
import {ObjectTranslator} from "./object-translator";
import {photoObjectName} from "./object-vocabulary";
import { MissionReadingLine } from "./adventure/MissionReadingLine";
import { useEffect, useId, useRef, useState } from "react";
import { useApp } from "./context";
import { dateText, download, errorText } from "./domain";
import { classroomSentences } from "./classroom-materials";
import {
  Badge,
  Button,
  Empty,
  Field,
  Icon,
  Loading,
  Modal,
  Notice,
  Select,
  Stats,
  useAction,
} from "./ui";

const TRANSLATION_LIMIT = 300;

export function Translator({ student = false, initialText = "" }) {
  const interfaceLanguage = useUiLanguage();
  const { repository, child, data, user } = useApp(),
    action = useAction();
  const [text, setText] = useState(initialText),
    [source, setSource] = useState("en"),
    [result, setResult] = useState(""),
    [save, setSave] = useState(false),
    [history, setHistory] = useState(null);
  const [mode, setMode] = useState("text");
  const modeId = useId();
  const [photoBusy, setPhotoBusy] = useState(false);
  const [objectWord, setObjectWord] = useState(null);
  const busy = action.busy || photoBusy;
  const target = source === "en" ? "fil" : "en";
  const label = (english, filipino) => interfaceLanguage === "fil" ? filipino : english;
  const speech = useSpeechState();
  const sampleGrade = user?.grade_levels?.[0] || 1;
  const canUsePhotoVocabulary = !student && user?.role === "educator";

  function useObjectWord(word, language) {
    stopSpeech();
    action.setError("");
    const from = language === "en" ? "fil" : "en";
    setObjectWord(word);
    setSource(from);
    setText(photoObjectName(word, from));
    setResult(photoObjectName(word, language));
  }

  function clearPhotoWord() {
    if (!objectWord) return;
    setObjectWord(null);
    setText("");
    setResult("");
  }

  async function translate(e) {
    e.preventDefault();
    if (busy || !text.trim()) return;
    if (objectWord) {
      useObjectWord(objectWord, target);
      return;
    }
    stopSpeech();
    await action.run(async () => {
      setResult("");
      const value = await repository.api(
        student ? "/v1/student-translation" : "/v1/translation",
        {
          text: text.trim(),
          source_language: source,
          target_language: source === "en" ? "fil" : "en",
          model_version: "helsinki-opus-mt-pretrained-v1",
          ...(!student
            ? { save_history: save }
            : { student_token: child.token }),
        },
        { student },
      );
      setResult(value.translation);
    });
  }
  return (
    <div className="translator-workspace">
      <div className="page-intro translator-intro">
        <h2>{uiText("English ↔ Filipino")}</h2>
        {!student && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              action.run(async () =>
                setHistory(await repository.api("/v1/ai/history")),
              )
            }
          >{uiText("My history")}</Button>
        )}
      </div>
      {canUsePhotoVocabulary && <div className="translator-tools">
        <div className="translator-modes" role="group" aria-label={label("Translation mode", "Paraan ng pagsasalin")}>
          <Button type="button" variant="secondary" icon="letters" aria-pressed={mode === "text"}
            aria-controls={modeId + "-text"} disabled={busy && mode !== "text"}
            onClick={() => { stopSpeech(); setMode("text"); }}>
            {label("Text", "Teksto")}
          </Button>
          <Button type="button" variant="secondary" icon="camera" aria-pressed={mode === "photo"}
            aria-controls={modeId + "-photo"} disabled={busy && mode !== "photo"}
            onClick={() => { stopSpeech(); setMode("photo"); }}>
            {label("Camera & photos", "Camera at larawan")}
          </Button>
        </div>
      </div>}
      {canUsePhotoVocabulary && <div id={modeId + "-photo"} hidden={mode !== "photo"}>
        <ObjectTranslator language={interfaceLanguage} target={target} selected={objectWord?.en}
          grade={sampleGrade}
          disabled={action.busy} onUse={useObjectWord} onReset={clearPhotoWord} onBusyChange={setPhotoBusy}/>
        {speech.error && <Notice error>{uiText(speech.error)}</Notice>}
      </div>}
      <form id={modeId + "-text"} hidden={mode !== "text"} className="translator panel" data-collection-draft="ignore" onSubmit={translate}>
        <div className="translator-languages">
          <strong>{source === "en" ? uiText("English") : uiText("Filipino")}</strong>
          <button
            type="button"
            className="icon-button"
            aria-label={uiText("Swap languages")}
            disabled={busy}
            onClick={() => {
              if (objectWord) useObjectWord(objectWord, source);
              else {
                stopSpeech();
                setSource(target);
                setResult("");
              }
            }}
          >
            <Icon name="translate" />
          </button>
          <strong>{source === "en" ? uiText("Filipino") : uiText("English")}</strong>
        </div>
        <div className="translator-columns">
          <div className="translator-compose">
            <textarea
              required
              maxLength={TRANSLATION_LIMIT}
              lang={source === "fil" ? "tl" : "en"}
              rows={3}
              aria-label={uiText("Text to translate")}
              placeholder={student ? (source === "en" ? "Halimbawa: The cat has a red cap." : "Halimbawa: May pulang sumbrero ang pusa.") : uiText("Type a short sentence…")}
              value={text}
              disabled={busy}
              onChange={(e) => {
                if (result) stopSpeech();
                setText(e.target.value);
                setResult("");
                setObjectWord(null);
              }}
            />
            <div className="translator-submit">
              <small>{text.length}/{TRANSLATION_LIMIT}</small>
              <Button type="submit" disabled={busy || !text.trim()}>
                {action.busy ? uiText("Translating…") : student && interfaceLanguage === "fil" ? "Isalin" : uiText("Translate")}
                <Icon name="arrow" />
              </Button>
            </div>
          </div>
          <div className="translation-output" lang={target === "fil" ? "tl" : "en"} aria-live="polite">
            <strong lang={interfaceLanguage}>{label("Translation", "Salin")}</strong>
            <div>{result || <span>{uiText("Your translation will appear here.")}</span>}</div>
          </div>
        </div>
        {!student && <div className="translator-bottom">
          {!student && !text && (
            <Button type="button" variant="secondary" disabled={action.busy} onClick={() => {
              setText(classroomSentences[sampleGrade][source]);
              setResult("");
            }}>{uiText("Try a Grade ")}{sampleGrade}{uiText(" sentence")}</Button>
          )}
          {!student && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={save}
                onChange={(e) => setSave(e.target.checked)}
              />{uiText("Save my private history")}</label>
          )}
        </div>}
        {result && (
          <div className="actions">
            {student && <ListenButton text={text.trim()} language={source} reading disabled={busy}>
              {label("Listen to the original", "Pakinggan ang orihinal")}
            </ListenButton>}
            <ListenButton text={result} language={source === "en" ? "fil" : "en"} reading={student} disabled={busy}>
              {student ? label("Listen to the translation", "Pakinggan ang salin") : uiText("Listen")}
            </ListenButton>
            <Button
              variant="ghost"
              type="button"
              onClick={() =>
                action.run(() => navigator.clipboard.writeText(result))
              }
            >{uiText("Copy")}</Button>
            <Button
              variant="ghost"
              type="button"
              onClick={() => {
                stopSpeech();
                setText("");
                setResult("");
                setObjectWord(null);
              }}
            >{uiText("Clear")}</Button>
          </div>
        )}
        {canUsePhotoVocabulary && result && speech.error && <Notice error>{uiText(speech.error)}</Notice>}
      </form>
      {action.error && <Notice error>{action.error}</Notice>}
      {history && (
        <Modal
          title={uiText("My translation history")}
          onClose={() => setHistory(null)}
          wide
        >
          {history.length ? (
            history.map((h) => (
              <article className="history-item" key={h.id}>
                <small>
                  {dateText(h.created_at)} · {h.model_version}
                </small>
                <p>{h.source_text}</p>
                <strong>{h.translation}</strong>
              </article>
            ))
          ) : (
            <Empty title={uiText("No saved translations yet")} />
          )}
        </Modal>
      )}
    </div>
  );
}
const MAX_RECORDING_SECONDS = 45;

function makeWavHeader(length) {
  const view = new DataView(new ArrayBuffer(44));
  const string = (offset, s) => {
    for (let i = 0; i < s.length; i++)
      view.setUint8(offset + i, s.charCodeAt(i));
  };
  string(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  string(8, "WAVE");
  string(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  string(36, "data");
  view.setUint32(40, length * 2, true);
  return new Uint8Array(view.buffer);
}

export function encodeWav(chunks, sampleRate = 16000, limit = MAX_RECORDING_SECONDS) {
  const count = chunks.reduce((n, c) => n + c.length, 0),
    samples = new Float32Array(count);
  let position = 0;
  for (const chunk of chunks) {
    samples.set(chunk, position);
    position += chunk.length;
  }
  const length = Math.min(16000 * limit, Math.floor((count * 16000) / sampleRate)),
    buffer = new ArrayBuffer(44 + length * 2),
    view = new DataView(buffer);
  new Uint8Array(buffer).set(makeWavHeader(length));
  for (let i = 0; i < length; i++) {
    const begin = Math.floor((i * sampleRate) / 16000),
      end = Math.min(
        count,
        Math.max(begin + 1, Math.floor(((i + 1) * sampleRate) / 16000)),
      );
    let value = 0;
    for (let j = begin; j < end; j++) value += samples[j];
    value = Math.max(-1, Math.min(1, value / (end - begin)));
    view.setInt16(44 + i * 2, value < 0 ? value * 32768 : value * 32767, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

function joinSentenceClips(clips) {
  let frames = 0;
  const ends = clips.map(clip => {
    frames += (clip.size - 44) / 2;
    return frames;
  });
  return {
    audio: new Blob([makeWavHeader(frames), ...clips.map(clip => clip.slice(44))], {type: "audio/wav"}),
    breaks: ends.slice(0, -1).join(","),
  };
}

function WordEchoClue({ word, language, lessonWords }) {
  const clue = lessonWords.find(pair => pair[language]?.toLowerCase() === word.toLowerCase());
  const otherLanguage = language === "en" ? "fil" : "en";
  return <div className="mission-echo-clue">
    <div>{uiText("Listen first. Then say the word.")}</div>
    {clue && <small>{uiText(language === "en" ? "Tagalog clue" : "English clue")} <strong lang={otherLanguage}>{clue[otherLanguage]}</strong></small>}
  </div>;
}

const MAX_READING_TEXT = 3000;
export function ReadingPractice({ student = false, passage = "", language = "en", embedded = false, materialId, materialVersion, pageIndex, adventureStepId, onChecked, lessonWords = [], pronunciationPractice = false }) {
  useUiLanguage();
  const { repository, child, user } = useApp(),
    action = useAction();
  const [recording, setRecording] = useState(false),
    [seconds, setSeconds] = useState(0),
    [audio, setAudio] = useState(null),
    [guidedClips, setGuidedClips] = useState(null),
    [url, setUrl] = useState(""),
    [checkedAudio, setCheckedAudio] = useState(null),
    [playbackTime, setPlaybackTime] = useState(null),
    [practiceWord, setPracticeWord] = useState(null),
    [results, setResults] = useState({}),
    [partIndex, setPartIndex] = useState(0),
    [lang, setLang] = useState(language),
    [text, setText] = useState(passage),
    [save, setSave] = useState(false);
  const sampleGrade = user?.grade_levels?.[0] || 1;
  const parts = splitReadingText(text, embedded);
  const part = parts[partIndex] || "";
  const result = results[partIndex];
  const invalidWord = parts.some((item) => item.length > 300);
  const hasReadableText = /[\p{L}\p{N}]/u.test(part) && !invalidWord;
  const recordingRef = useRef(null), collectionAudioId = useRef(null);
  const joinedAudioId = useRef(null);
  const playbackRef = useRef(null);
  const isMissionReading = Boolean(embedded && student && adventureStepId);
  const inlineFeedback = isMissionReading || pronunciationPractice;
  const sentences = part.trim().split(/(?<=[.!?])\s+(?=\S)/u);
  const guided = guidedClips !== null;
  const retryBySentence = isMissionReading && !guided && sentences.length > 1 &&
    result?.recognition_status === "unclear" && result.speech_detected && !action.error;
  const sentenceIndex = guidedClips?.length ?? 0;
  const finalSentence = !guided || sentenceIndex === sentences.length - 1;
  const activeSentence = guided && !result ? sentences[sentenceIndex] : part;
  const recordingLimit = guided ? Math.floor(MAX_RECORDING_SECONDS / sentences.length) : MAX_RECORDING_SECONDS;
  const speech = useSpeechState();
  useEffect(() => { stopSpeech(); }, [part, lang]);
  const alive = useRef(true);
  
  useEffect(() => {
    const recordingToPlay = checkedAudio || audio;
    setPlaybackTime(null);
    if (!recordingToPlay) {
      setUrl("");
      return;
    }
    const object = URL.createObjectURL(recordingToPlay);
    setUrl(object);
    return () => URL.revokeObjectURL(object);
  }, [audio, checkedAudio]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stopSpeech();
      const r = recordingRef.current;
      if (r) {
        clearInterval(r.timer);clearInterval(r.checkpoint);
        if(repository.collection)void persistRecording(r,true,true);
        r.stream.getTracks().forEach((t) => t.stop());
        r.context.close();
        recordingRef.current = null;
      }
    };
  }, []);
  
  function clearPassage() {
    setCheckedAudio(null);
    action.setError("");
    setPartIndex(0);
    setAudio(null);
    setResults({});
    setGuidedClips(null);
  }

  function changePart(index) {
    setCheckedAudio(null);
    action.setError("");
    stopSpeech();
    setPartIndex(index);
    setAudio(null);
    setSeconds(0);
    setGuidedClips(null);
  }

  function chooseRecordingMode(useSentences) {
    setCheckedAudio(null);
    action.setError("");
    stopSpeech();
    setAudio(null);
    setResults(current => ({ ...current, [partIndex]: null }));
    setGuidedClips(useSentences ? [] : null);
  }

  function nextSentence() {
    setGuidedClips(current => [...current, audio]);
    stopSpeech();
    setAudio(null);
    setSeconds(0);
  }

  async function persistRecording(r,complete=false,interrupted=false){
    if(!repository.collection || !r.chunks.length)return;
    const frames=r.chunks.reduce((sum,chunk)=>sum+chunk.length,0);
    const blob=encodeWav(r.chunks,r.sampleRate,r.limit);
    try {await repository.captureRecording(blob,{...r.collectionMeta,revision:frames*2+(complete?1:0),complete,interrupted},r.collectionToken);}
    catch(error){if(alive.current)action.setError(error.message);}
  }
  function stop() {
    const r = recordingRef.current;
    if (!r) return;
    clearInterval(r.timer);clearInterval(r.checkpoint);
    if(repository.collection)void persistRecording(r,true);
    r.node.port.onmessage = null;
    r.node.disconnect();
    r.stream.getTracks().forEach((t) => t.stop());
    r.context.close();
    const hasAudio = r.chunks.some((chunk) => chunk.some((sample) => Math.abs(sample) >= 16 / 32768));
    if (hasAudio) setAudio(encodeWav(r.chunks, r.sampleRate, r.limit));
    else action.setError(uiText("No speech was recorded. Read aloud and try recording again."));
    recordingRef.current = null;
    setRecording(false);
  }
  async function start() {
    await action.run(async () => {
      if (playbackRef.current && !playbackRef.current.paused) playbackRef.current.pause();
      stopSpeech();
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error(
          "Microphone recording needs a supported browser on localhost or HTTPS.",
        );
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
      if (!alive.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      let context;
      try {
        context = new AudioContext({ sampleRate: 16000 });
        const code =
          "registerProcessor('lk-capture',class extends AudioWorkletProcessor{process(inputs){if(inputs[0]&&inputs[0][0])this.port.postMessage(inputs[0][0].slice());return true}})";
        const module = URL.createObjectURL(
          new Blob([code], { type: "application/javascript" }),
        );
        try {
          await context.audioWorklet.addModule(module);
        } finally {
          URL.revokeObjectURL(module);
        }
        if (!alive.current) {
          stream.getTracks().forEach((t) => t.stop());
          await context.close();
          return;
        }
        const node = new AudioWorkletNode(context, "lk-capture"),
          source = context.createMediaStreamSource(stream),
          lowRumbleFilter = context.createBiquadFilter(),
          mute = context.createGain();
        lowRumbleFilter.type = "highpass";
        lowRumbleFilter.frequency.value = 80;
        lowRumbleFilter.Q.value = 0;
        mute.gain.value = 0;
        source.connect(lowRumbleFilter).connect(node);
        node.connect(mute).connect(context.destination);
        const chunks = [];
        let captured = 0;
        node.port.onmessage = (e) => {
          chunks.push(e.data);
          captured += e.data.length;
          if (captured >= context.sampleRate * recordingLimit) stop();
        };
        const recordedSentence = result ? 0 : sentenceIndex;
        const recordingText = guided ? sentences[recordedSentence] : part;
        const r = {
          stream,
          context,
          node,
          chunks,
          sampleRate: context.sampleRate,
          limit: recordingLimit,
          elapsed: 0,
          collectionMeta:{id:crypto.randomUUID(),child_id:student?child?.child?.id:null,material_id:materialId||null,material_version:materialVersion||null,page:pageIndex??null,part_index:partIndex,adventure_step_id:adventureStepId||null,expected_text:recordingText,language:lang,preview:!student},
          collectionToken:student?child?.token:null,
        };
        if (guided) r.collectionMeta.sentence_index = recordedSentence;
        if(repository.collection)r.checkpoint=setInterval(()=>{void persistRecording(r,false);},2000);
        recordingRef.current = r;collectionAudioId.current=r.collectionMeta.id;
        joinedAudioId.current = null;
        if (guided && result) setGuidedClips([]);
        setSeconds(0);
        setCheckedAudio(null);
        setAudio(null);
        setResults((current) => ({ ...current, [partIndex]: null }));
        setRecording(true);
        r.timer = setInterval(() => {
          r.elapsed++;
          setSeconds(r.elapsed);
          if (r.elapsed >= recordingLimit) stop();
        }, 1000);
        await context.resume();
      } catch (e) {
        stream.getTracks().forEach((t) => t.stop());
        context?.close();
        throw e;
      }
    });
  }
  async function assess(e) {
    e.preventDefault();
    await action.run(async () => {
      if (playbackRef.current && !playbackRef.current.paused) playbackRef.current.pause();
      if (!audio || !hasReadableText) throw new Error(uiText("Record this part first."));
      if (!finalSentence) return;
      const form = new FormData();
      const combined = guided ? joinSentenceClips([...guidedClips, audio]) : null;
      form.append("audio", combined?.audio ?? audio, "reading.wav");
      form.append("expected_text", part);
      if (combined) form.append("clip_breaks", combined.breaks);
      if (pronunciationPractice) form.append("word_practice", "true");
      if (repository.collection) {
        if (combined) {
          joinedAudioId.current ??= crypto.randomUUID();
          const id = joinedAudioId.current;
          await repository.captureRecording(combined.audio, {
            id, child_id: child?.child?.id, material_id: materialId, material_version: materialVersion,
            page: pageIndex, part_index: partIndex, adventure_step_id: adventureStepId, expected_text: part,
            language: lang, revision: combined.audio.size - 43, complete: true,
          }, child.token);
          form.append("collection_recording_id", id);
        } else if (collectionAudioId.current) {
          form.append("collection_recording_id", collectionAudioId.current);
        }
      }
      form.append("language", lang);
      if (student && adventureStepId) {
        form.append('adventure_step_id', adventureStepId);
        form.append('page_index', String(pageIndex ?? 0));
        form.append('part_index', String(partIndex));
      }
      if (student) form.append("student_token", child.token);
      else form.append("save_attempt", String(save));
      const response = await repository.api(
        `/v1/ai/${student ? "student-reading" : "reading"}`,
        form,
        { student },
      );
      onChecked?.(response);
      if (combined) setCheckedAudio(combined.audio);
      if (inlineFeedback && ["unclear", "no_speech"].includes(response.recognition_status)) {
        setResults((current) => ({ ...current, [partIndex]: response }));
        return;
      }
      if (response.recognition_status === "unclear") {
        throw new Error(uiText("The recording was hard to understand. Listen to it or move closer to the microphone and try again."));
      }
      const checkedSounds = inlineFeedback && response.recognition_status === "recognized" &&
        response.pronunciation_assessment_available === true;
      if (response.speech_detected === false || (!checkedSounds && !(response.transcript || response.recognized_text)?.trim())) {
        setAudio(null);
        throw new Error(uiText("No clear speech was detected. Move closer to the microphone and try again."));
      }
      setResults((current) => ({ ...current, [partIndex]: response }));
    });
  }
  return (
    <>
      {!embedded && <div className="page-intro">
        <div>
          <span className="eyebrow">{uiText("FIND YOUR READING VOICE")}</span>
          <h2>{uiText("A little practice. A little more confidence.")}</h2>
          <p>{uiText("Practice a word, a sentence, or a longer passage. See which words the recording matches.")}</p>
        </div>
      </div>}
      <section className={`panel reading-panel${embedded ? " story-reading-panel" : ""}`} aria-label={embedded ? uiText("Story reading practice") : undefined}>
        <form className="form-stack" onSubmit={assess}>
          {!embedded && <Select
            label={uiText("Reading language")}
            value={lang}
            disabled={recording || action.busy}
            onChange={(e) => { setLang(e.target.value); clearPassage(); }}
            values={[
              ["en", "English"],
              ["fil", "Filipino"],
            ]}
          />}
          {inlineFeedback ? <MissionReadingLine part={activeSentence} language={lang} result={result} error={action.error}
            playbackTime={playbackTime} pronunciationPractice={pronunciationPractice} retryBySentence={retryBySentence}
            onPractice={isMissionReading && !action.busy ? word => {
              if (playbackRef.current && !playbackRef.current.paused) playbackRef.current.pause();
              stopSpeech();
              setPracticeWord(word);
            } : undefined}
            label={pronunciationPractice ? uiText("Say this word") :
              guided && !result ? uiText("Sentence {0} of {1}", [sentenceIndex + 1, sentences.length]) : undefined}/> :
          <Field label={uiText(embedded ? "Story words to read" : "Type the words you will read aloud")} hint={embedded ? undefined : text.length + "/" + MAX_READING_TEXT}>
            <textarea
              required
              aria-label={uiText(embedded ? "Story words to read" : "Type the words you will read aloud")}
              readOnly={embedded}
              maxLength={embedded ? undefined : MAX_READING_TEXT}
              spellCheck
              lang={lang === "fil" ? "fil-PH" : "en"}
              rows={embedded ? 3 : 4}
              value={embedded ? part : text}
              disabled={!embedded && (recording || action.busy)}
              onChange={(e) => { setText(e.target.value); clearPassage(); }}
              placeholder={uiText("Example: Good morning everyone")}
              style={embedded ? undefined : {fontSize: '16px', fontWeight: 'bold'}}
            />
          </Field>}
          {invalidWord && <Notice error>{uiText("Add spaces between long groups of letters.")}</Notice>}
          {!embedded && !student && !text && (
            <Button type="button" variant="secondary" disabled={action.busy}
              onClick={() => { setText(classroomSentences[sampleGrade][lang]); clearPassage(); }}>{uiText("Try a Grade ")}{sampleGrade}{uiText(" sentence")}</Button>
          )}
          {parts.length > 1 && !invalidWord && (
            <div className={embedded ? "story-parts" : undefined}><Notice>
              <strong>{uiText("Part {0} of {1}", [partIndex + 1, parts.length])}</strong>
              {!embedded && <p lang={lang === "fil" ? "fil-PH" : "en"}>{part}</p>}
              <div className="actions">
                <Button type="button" variant="secondary"
                  disabled={recording || action.busy || partIndex === 0}
                  onClick={() => changePart(partIndex - 1)}>{uiText("Previous part")}</Button>
                <Button type="button" variant="secondary"
                  disabled={recording || action.busy || partIndex === parts.length - 1}
                  onClick={() => changePart(partIndex + 1)}>{uiText("Next part")}</Button>
              </div>
              <small>{uiText("{0} of {1} parts checked", [Object.values(results).filter((item) => item?.transcript || item?.recognized_text).length, parts.length])}</small>
            </Notice></div>
          )}
          {hasReadableText && (
            <>
              <div className="actions">
                <ListenButton text={activeSentence} language={lang} reading className="button secondary story-listen-model"
                  disabled={recording || action.busy}>{embedded?"Pakinggan":uiText("Listen before recording")}</ListenButton>
                <ListenButton text={activeSentence} language={lang} reading slow className="button ghost"
                  disabled={recording || action.busy}>{embedded?"Dahan-dahan":uiText("Listen slowly")}</ListenButton>
              </div>
              {!embedded && <small>{uiText("Check the spelling and choose the language of the words before listening.")}</small>}
            </>
          )}
          {["loading", "playing"].includes(speech.status) && (
            <div className="actions">
              <span role="status">{uiText(speech.status === "loading" ? "Preparing audio…" : "Reading aloud…")}</span>
              <Button type="button" variant="ghost" onClick={stopSpeech}>{uiText("Stop reading")}</Button>
            </div>
          )}
          <div className="recording-controls" data-recording={recording}>
            {!embedded && <div className={`microphone ${recording ? "recording" : ""}`}>
              <Icon name="mic" size={38} />
            </div>}
            <strong>
              {recording
                ? uiText("🔴 Recording · {0}s / {1}s", [seconds, recordingLimit])
                : hasReadableText
                  ? uiText(embedded ? "Read aloud at your own pace." : "Read the words at your own pace. Pauses are okay.")
                  : uiText("Enter a word or sentence first")}
            </strong>
            <Button
              type="button"
              variant={recording ? "danger" : "secondary"}
              disabled={action.busy || !hasReadableText}
              onClick={recording ? stop : start}
            >
              {recording ? uiText("Stop recording") : uiText("🎤 Start recording")}
            </Button>
            {embedded && !finalSentence && <Button type="button" disabled={!audio || recording || action.busy}
              onClick={nextSentence}>{uiText("Next sentence")}</Button>}
            {embedded && finalSentence && <Button type="submit" disabled={!audio || !hasReadableText || recording || action.busy}>
              {action.busy ? uiText("🎧 Listening carefully…") : uiText("Check my reading")}
            </Button>}
          </div>
          {isMissionReading && sentences.length > 1 && result?.adventure_evidence?.part_passed !== true &&
            <Button type="button" variant={retryBySentence ? "secondary" : "ghost"} disabled={recording || action.busy}
              onClick={() => chooseRecordingMode(!guided)}>
              {uiText(guided ? "Read the whole line" : "Read one sentence at a time")}
            </Button>}
          {url && (
            <audio ref={playbackRef} controls src={url} aria-label={uiText("Your reading recording")}
              onPlay={event => { stopSpeech(); setPlaybackTime(event.currentTarget.currentTime); }}
              onTimeUpdate={event => { if (!event.currentTarget.paused) setPlaybackTime(event.currentTarget.currentTime); }}
              onPause={() => setPlaybackTime(null)} onEnded={() => setPlaybackTime(null)} />
          )}
          {!embedded && !student && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={save}
                onChange={(e) => setSave(e.target.checked)}
              />{uiText("Save word counts for this recording")}</label>
          )}
          {embedded ? <details className="story-reading-help"><summary>{uiText("About reading checks")}</summary>
            <p>{uiText(inlineFeedback
              ? "Reading checks match words. Some Short a activities also listen for the vowel sound."
              : "This checks recognized words, not a pronunciation grade.")}</p>
            <small>{repository.collection ? "Collection mode: recordings and input are retained on this laptop. Audio checkpoints are saved every two seconds and when recording stops. AI recognition is separate from saving and does not diagnose pronunciation." : uiText("Recordings and transcripts are used for this request and are not kept by LinguaKids. Recognition can miss accents and background speech; it does not diagnose pronunciation.")}</small>
          </details> : <small>{repository.collection ? "Collection mode: recordings and input are retained on this laptop. Audio checkpoints are saved every two seconds and when recording stops. AI recognition is separate from saving and does not diagnose pronunciation." : uiText("Recordings and transcripts are used for this request and are not kept by LinguaKids. Recognition can miss accents and background speech; it does not diagnose pronunciation.")}</small>}
          {action.error && !inlineFeedback && <Notice error>{action.error}</Notice>}
          {!embedded && <Button type="submit" disabled={!audio || !hasReadableText || recording || action.busy}>
            {action.busy ? uiText("🎧 Listening carefully…") : uiText("Check my reading")}
          </Button>}
          {speech.error && <Notice error>{uiText(speech.error)}</Notice>}
        </form>
        {practiceWord && <Modal title={uiText("Practice {0}", [practiceWord])} onClose={() => setPracticeWord(null)}>
          <WordEchoClue word={practiceWord} language={lang} lessonWords={lessonWords}/>
          <ReadingPractice key={practiceWord} embedded student pronunciationPractice
            passage={practiceWord} language={lang} />
          <div className="actions modal-actions">
            <Button type="button" variant="secondary" onClick={() => setPracticeWord(null)}>{uiText("Back to the sentence")}</Button>
          </div>
        </Modal>}
        {result && !inlineFeedback && (
          <div className="reading-result">
            <h3>{uiText("Here's what we heard")}</h3>
            <p>
              {result.transcript || result.recognized_text ||
                uiText("No clear speech was detected. Move closer to the microphone and try again.")}
            </p>
            
            {(result.transcript || result.recognized_text) && result.word_results?.length > 0 && (
              <div className="word-level-feedback">
                <h4>{uiText("Word-by-word feedback:")}</h4>
                <div className="word-grid">
                  {result.word_results.map((wordInfo, i) => (
                    <div 
                    key={i}
                    className={`word-item ${wordInfo.correct ? 'correct' : 'unconfirmed'}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '8px 12px',
                        margin: '4px',
                        borderRadius: '8px',
                        backgroundColor: wordInfo.correct ? '#d4edda' : '#fff3d3',
                        border: wordInfo.correct ? '2px solid #268043' : '2px solid #b78315',
                        fontSize: '18px',
                        fontWeight: 'bold'
                      }}
                    >
                      <span aria-label={uiText(wordInfo.correct ? "{0} matched" : "{0} not confirmed", [wordInfo.word])}>
                        {wordInfo.word}
                      </span>
                      {!wordInfo.correct && (
                        <ListenButton
                          text={wordInfo.word}
                          language={lang}
                          slow
                          reading
                          className="button ghost"
                          aria-label={uiText("Listen to an example of {0}", [wordInfo.word])}
                          disabled={recording || action.busy}
                        />
                      )}
                    </div>
                  ))}
                </div>
                <p style={{marginTop: '16px', fontSize: '14px', color: '#666'}}>
                  {uiText("Green words matched. Yellow words were not confirmed by the app. Listen to your recording to check them.")}</p>
              </div>
            )}
            
            {(result.transcript || result.recognized_text) && (
              <Stats items={[
                ["Words matched", result.matched_words?.length || 0, "check"],
                ["Words not confirmed", result.missing_words?.length || 0, "book"],
              ]} />
            )}
            {(result.transcript || result.recognized_text) && partIndex < parts.length - 1 && (
              <Button type="button" disabled={recording || action.busy}
                onClick={() => changePart(partIndex + 1)}>{uiText("Record the next part")}</Button>
            )}
          </div>
        )}
      </section>
    </>
  );
}
export function AIManagement() {
  useUiLanguage();
  const { repository, data } = useApp(),
    action = useAction();
  const [jobs, setJobs] = useState(null),
    [queue, setQueue] = useState(false);
  async function load() {
    await action.run(async () => setJobs(await repository.api("/v1/ai/jobs")));
  }
  useEffect(() => {
    load();
  }, []);
  return (
    <>
      <div className="page-intro">
        <div>
          <span className="eyebrow">{uiText("THOUGHTFUL TOOLS FOR LEARNING")}</span>
          <h2>{uiText("Training runs")}</h2>
          <p>{uiText("Queue and monitor training runs. Datasets, packages, and model review are available in the tabs above.")}</p>
        </div>
        <div className="actions">
          <Button
            variant="secondary"
            icon="refresh"
            disabled={action.busy}
            onClick={load}
          >{uiText("Refresh")}</Button>
          <Button icon="plus" onClick={() => { action.setError(""); setQueue(true); }}>{uiText("Start training job")}</Button>
        </div>
      </div>
      <ModelEvidence/>
      <Stats
        items={[
          [
            "Approved datasets",
            data.records.filter(
              (r) => r.kind === "dataset" && r.status === "published",
            ).length,
            "table",
          ],
          ["Training jobs", jobs?.length ?? "—", "spark"],
          ["Active model", data.model_status?.available ? data.model_status.version : "None", "layers"],
        ]}
      />
      {!queue && action.error && <Notice error>{action.error}</Notice>}
      {jobs === null && !action.error ? (
        <Loading />
      ) : (
        <div className="record-list">
          {(jobs || []).map((job) => (
            <article className="panel" key={job.id}>
              <div className="section-heading">
                <h3>{uiText("Training run · ")}{job.id.slice(0, 8)}</h3>
                <Badge>{job.status}</Badge>
              </div>
              <p>
                {dateText(job.created_at)} · {job.configuration?.epochs}{uiText(" epochs · batch ")}{job.configuration?.batch_size}
              </p>
              <progress
                max="100"
                value={
                  job.status === "completed"
                    ? 100
                    : typeof job.progress === "number"
                      ? job.progress
                      : job.progress?.percent
                }
              />
              <small>{uiText("Stage: ")}{job.progress?.phase || job.status}</small>
              {job.error && <p className="job-error-summary">{uiText("This run reported an error. Open run details to review it.")}</p>}
              <details className="admin-disclosure"><summary>{uiText("Run details")}</summary>
              {job.error && (
                <Notice error>
                  {typeof job.error === "string"
                    ? job.error
                    : JSON.stringify(job.error)}
                </Notice>
              )}
              {job.metrics && (
                <div className="metric-list">
                  {Object.entries(job.metrics).map(([direction, value]) => (
                    <div key={direction}>
                      <strong>{direction.replaceAll("_", " ")}</strong>
                      <p>
                        {typeof value === "object"
                          ? Object.entries(value)
                              .filter(([, v]) => typeof v !== "object")
                              .map(([k, v]) => `${k}: ${v}`)
                              .join(" · ")
                          : String(value)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              {job.status === "completed" && (
                <Notice>{uiText("Training completed. Human review and measured evaluation are still required before approval and activation.")}</Notice>
              )}
              <Button
                variant="ghost"
                onClick={() =>
                  download(
                    `training-${job.id}.json`,
                    JSON.stringify(job, null, 2),
                  )
                }
              >{uiText("Download run details")}</Button>
              </details>
            </article>
          ))}
        </div>
      )}
      {jobs?.length === 0 && <Empty title={uiText("No training jobs yet")} />}
      {queue && (
        <Modal title={uiText("Start a training job")} onClose={() => setQueue(false)}>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              action.run(async () => {
                await repository.api("/v1/ai/jobs", {
                  dataset_record_id: f.get("dataset"),
                  epochs: Number(f.get("epochs")),
                  batch_size: Number(f.get("batch")),
                });
                setQueue(false);
                setJobs(await repository.api("/v1/ai/jobs"));
              });
            }}
          >
            <p>{uiText("Use reviewed data with documented usage rights. Training keeps one copy of repeated pairs. Edit conflicting translations under Datasets.")}</p>
            <Select
              label={uiText("Approved dataset")}
              name="dataset"
              required
              values={[
                ["", "Choose a dataset"],
                ...data.records
                  .filter(
                    (r) => r.kind === "dataset" && r.status === "published",
                  )
                  .map((r) => [r.id, r.title]),
              ]}
            />
            <Field
              label={uiText("Epochs")}
              type="number"
              name="epochs"
              min={1}
              max={20}
              defaultValue={1}
              required
            />
            <Field
              label={uiText("Batch size")}
              type="number"
              name="batch"
              min={1}
              max={16}
              defaultValue={2}
              required
            />
            {action.error && <Notice error>{action.error}</Notice>}
            <Button type="submit" disabled={action.busy}>{uiText("Queue training job")}</Button>
          </form>
        </Modal>
      )}
    </>
  );
}
export function ModelRegistry() {
  useUiLanguage();
  const { repository, data, refresh } = useApp(),
    action = useAction();
  const [importing, setImporting] = useState(false),
    [payload, setPayload] = useState(null),
    [notes, setNotes] = useState(""),
    [confirm, setConfirm] = useState(null);
  return (
    <>
      <div className="page-intro">
        <div>
          <span className="eyebrow">{uiText("REVIEW BEFORE RELEASE")}</span>
          <h2>{uiText("Model registry")}</h2>
          <p>{uiText("Measured results and human review guide every approval.")}</p>
        </div>
        <Button
          icon="plus"
          onClick={() => {
            setImporting(true);
            setPayload(null);
          }}
        >{uiText("Import model & evaluation")}</Button>
      </div>
      {action.error && <Notice error>{action.error}</Notice>}
      <Notice>
        {data.model_status?.available
          ? uiText("Active model: {0} ({1})", [data.model_status.version, data.model_status.source])
          : uiText("No translation model is active. Mount and review an approved model before activation.")}
      </Notice>
      {data.active_model && (
        <Button
          variant="secondary"
          onClick={() => setConfirm({ rollback: true })}
        >{uiText("Roll back active model")}</Button>
      )}
      <div className="record-list">
        {data.models.map((model) => (
          <article className="panel" key={model.id}>
            <div className="section-heading">
              <h3>
                {model.name} · {model.version}
              </h3>
              <Badge>{model.state}</Badge>
            </div>
            <details className="admin-disclosure"><summary>{uiText("Evaluation & artifact details")}</summary>
            <small>{uiText("SHA-256: ")}{model.artifact_checksum}</small>
            <p>{model.artifact_uri}</p>
            <div className="metric-list">
              {(data.model_evaluations || [])
                .filter((e) => e.model_version_id === model.id)
                .map((e) => (
                  <div key={e.id}>
                    <strong>{e.direction}</strong>
                    <p>{uiText("BLEU ")}{e.sacrebleu}{uiText(" · chrF ")}{e.chrf} · {e.sample_count}{" "}{uiText("samples")}</p>
                    <small>{e.human_review?.notes}</small>
                  </div>
                ))}
            </div>
            </details>
            <div className="actions">
              {model.state === "candidate" && (
                <Button
                  variant="secondary"
                  onClick={() => setConfirm({ model, approve: true })}
                >{uiText("Approve reviewed model")}</Button>
              )}
              {model.state === "approved" && (
                <Button onClick={() => setConfirm({ model })}>{uiText("Activate model")}</Button>
              )}
            </div>
          </article>
        ))}
      </div>
      {!data.models.length && <Empty title={uiText("No models registered yet")} />}
      {importing && (
        <Modal
          title={uiText("Import model & measured evaluation")}
          onClose={() => setImporting(false)}
        >
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              action.run(async () => {
                if (!payload)
                  throw new Error("Choose the model registration JSON file.");
                await repository.rpc(
                  payload.manifest?.provenance === "upstream_pretrained"
                    ? "register_pretrained_model"
                    : "register_trained_model",
                  { p_data: { ...payload, review_notes: notes } },
                );
                await refresh();
                setImporting(false);
              });
            }}
          >
            <p>{uiText("Choose a registration JSON containing the hosted artifact, checksum, provenance, and measured results for both directions.")}</p>
            <Field label={uiText("Registration JSON")}>
              <input
                type="file"
                required
                accept=".json,application/json"
                onChange={async (e) => {
                  await action.run(async () => {
                    const file = e.target.files[0];
                    if (file.size > 1000000)
                      throw new Error(
                        "Choose a registration file smaller than 1 MB.",
                      );
                    setPayload(JSON.parse(await file.text()));
                  });
                }}
              />
            </Field>
            {payload && (
              <Notice>
                {payload.name} · {payload.version}
              </Notice>
            )}
            <Field label={uiText("Human review notes")}>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                required
                minLength={20}
                rows={5}
              />
            </Field>
            {action.error && <Notice error>{action.error}</Notice>}
            <Button type="submit" disabled={action.busy}>{uiText("Register candidate")}</Button>
          </form>
        </Modal>
      )}
      {confirm && (
        <Modal
          title={
            confirm.rollback
              ? uiText("Roll back active model")
              : confirm.approve
                ? uiText("Approve reviewed model")
                : uiText("Activate translation model")
          }
          onClose={() => setConfirm(null)}
        >
          <p>
            {confirm.rollback
              ? uiText("Return to the previous approved model.")
              : `${confirm.model.name} · ${confirm.model.version}`}
          </p>
          <p>
            {confirm.approve
              ? uiText("Confirm you reviewed both translation directions and their classroom suitability.")
              : uiText("The approved artifact must be mounted on the private inference service. This affects subsequent translation requests.")}
          </p>
          {action.error && <Notice error>{action.error}</Notice>}
          <Button
            disabled={action.busy}
            onClick={() =>
              action.run(async () => {
                if (confirm.approve)
                  await repository.rpc("approve_trained_model", {
                    p_id: confirm.model.id,
                  });
                else
                  await repository.rpc("workspace_model_action", {
                    p_id: confirm.model?.id || null,
                    p_checksum: confirm.model?.artifact_checksum || "",
                    p_rollback: !!confirm.rollback,
                  });
                await refresh();
                setConfirm(null);
              })
            }
          >{uiText("Confirm")}{" "}
            {confirm.approve
              ? uiText("approval")
              : confirm.rollback
                ? uiText("rollback")
                : uiText("activation")}
          </Button>
        </Modal>
      )}
    </>
  );
}


