import { useEffect, useRef, useState } from "react";
import { useApp } from "./context";
import { uiText, useUiLanguage } from "./i18n";
import { ListenButton } from "./listen-button";
import { Button, Notice, Search } from "./ui";
import vocabulary from "./photo-vocabulary.json";
import everyday from "./everyday-vocabulary.json";
import { objectVocabulary } from "./object-vocabulary";

const learningWords = new Map(Object.values(vocabulary).flatMap(cards =>
  Object.entries(cards).map(([en, details]) => [en, { en, fil: objectVocabulary[en], details }]),
));
for (const [en, [fil, , ...details]] of Object.entries(everyday)) {
  learningWords.set(en, { en, fil, details });
}
const normalized = text => text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
const findWords = (words, term) => [...words].filter(word => normalized(word.en) === term || (word.fil && normalized(word.fil) === term));

async function savedLookup(term, signal) {
  const known = findWords(learningWords.values(), term);
  if (known.length) return { words: known, suggestions: [] };
  try {
    const response = await fetch("/offline-library.json", { signal });
    if (!response.ok) return { words: [], suggestions: [] };
    const { dictionary } = await response.json();
    const words = findWords(dictionary, term);
    const suggestions = [...new Set(dictionary.flatMap(word => [word.en, word.fil])
      .filter(word => word.startsWith(term) && word !== term))].slice(0, 5);
    return { words, suggestions };
  } catch (error) {
    if (signal.aborted) throw error;
    return { words: [], suggestions: [] };
  }
}

function BilingualWord({ word }) {
  const [definitionEn, definitionFil, exampleEn, exampleFil] = word.details || [];
  return <article className="dictionary-word-card">
    {[["en", word.en, definitionEn, exampleEn], ["fil", word.fil, definitionFil, exampleFil]].filter(([, text]) => text).map(([language, text, definition, example]) =>
      <div key={language} className="dictionary-word-side" lang={language}>
        <small>{uiText(language === "en" ? "English" : "Filipino")}</small>
        <div className="dictionary-word-name"><strong>{text}</strong><ListenButton text={text} language={language} aria-label={uiText("Listen to “{0}”", [text])}>{uiText("Listen")}</ListenButton></div>
        {definition && <p>{definition}</p>}
        {example && <p className="dictionary-example">{example}</p>}
      </div>
    )}
  </article>;
}

export function DictionaryLookup({ query, onChange, student = false }) {
  useUiLanguage();
  const { repository } = useApp();
  const [ownQuery, setOwnQuery] = useState("");
  const term = normalized(query ?? ownQuery);
  const change = onChange ?? setOwnQuery;
  const [state, setState] = useState(null);
  const request = useRef(null);

  useEffect(() => () => request.current?.abort(), []);

  async function lookup(value) {
    const word = normalized(value);
    if (!word || word.length > 80 || !/^[\p{L}\p{M}\p{N}\s'’\-]+$/u.test(word) || !/\p{L}/u.test(word)) {
      setState({ term: word, invalid: true });
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setState({ term: word, busy: true });
    try {
      const saved = await savedLookup(word, controller.signal);
      if (controller.signal.aborted) return;
      if (saved.words.length || student || repository.collection || repository.preview) {
        setState({ term: word, data: saved });
      } else {
        const data = await repository.api("/v1/dictionary?q=" + encodeURIComponent(word), undefined, {
          signal: controller.signal, student: true,
        });
        if (!Array.isArray(data?.entries)) throw new Error("Dictionary response unavailable.");
        if (!controller.signal.aborted) setState({ term: word, data });
      }
    } catch {
      if (!controller.signal.aborted) setState({ term: word, error: true });
    }
  }

  const visible = state?.term === term ? state : null;
  const data = visible?.data;
  return (
    <section className={`dictionary-lookup${student ? " student-dictionary" : ""}`} aria-label={uiText("Dictionary lookup")}>
      <form className="actions dictionary-search" onSubmit={event => { event.preventDefault(); void lookup(term); }}>
        <Search label={uiText("Search dictionary")} placeholder={uiText("Search English or Filipino")}
          value={query ?? ownQuery} onChange={value => { request.current?.abort(); setState(null); change(value); }} />
        <Button type="submit" icon="search" disabled={!term || term.length > 80 || visible?.busy}>
          {uiText(student ? "Find word" : "Look up definitions")}
        </Button>
      </form>
      {student && !term && <div className="dictionary-starters">
        {["cat", "lapis", "map"].map(word => <Button key={word} variant="secondary" onClick={() => { change(word); void lookup(word); }}>{word}</Button>)}
      </div>}
      {(term.length > 80 || visible?.invalid) && <Notice>{uiText("Enter a word or short phrase to look up.")}</Notice>}
      {visible?.busy && <p role="status">{uiText("Looking up definitions…")}</p>}
      {visible?.error && <Notice error>{uiText("The online dictionary is unavailable. Check your connection and try again.")}</Notice>}
      {data?.words?.length > 0 && <div className="dictionary-matches" aria-live="polite">
        {data.words.map(({ en, fil, details }) => <BilingualWord key={en + ":" + fil} word={{ en, fil, details }}/>)}
      </div>}
      {data?.entries?.length > 0 && (
        <article className="panel">
          <h3>{data.word}</h3>
          {data.entries.map((entry, index) => (
            <section key={index}>
              <h4>{uiText(entry.language === "fil" ? "Tagalog" : "English")} · {entry.part_of_speech}</h4>
              {data.entries.findIndex((item) => item.language === entry.language) === index &&
                <ListenButton text={data.word} language={entry.language}>{uiText("Listen")}</ListenButton>}
              <ol>{entry.definitions.map((definition, i) => <li key={i}>{definition}</li>)}</ol>
            </section>
          ))}
          {data.offline?<small>{uiText('Saved bilingual word list · available offline')}</small>:<small>
            <a href={"https://en.wiktionary.org/wiki/" + encodeURIComponent(data.word)} target="_blank" rel="noreferrer">Wiktionary</a>
            {" · "}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>
          </small>}
        </article>
      )}
      {data && !data.entries?.length && !data.words?.length && (
        <Notice>
          {uiText(student || repository.collection || repository.preview ? "This word is not in the learning dictionary. Check the spelling." : "No English or Tagalog definition found. Check the spelling.")}
          {data.suggestions?.length > 0 && (
            <div className="actions">{data.suggestions.map((suggestion) => (
              <Button key={suggestion} type="button" variant="ghost" onClick={() => { change(suggestion); void lookup(suggestion); }}>
                {suggestion}
              </Button>
            ))}</div>
          )}
        </Notice>
      )}
    </section>
  );
}
