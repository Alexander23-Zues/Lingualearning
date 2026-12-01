import io
import wave
from types import SimpleNamespace

import numpy as np
import pytest

from app.pronunciada_practice import PronunciadaPractice
from app.reading import ReadingRuntime, Recognition


def prediction(*, score=0.98, minimum_sound=0.98, issues=(), speech=0.25, coaching=()):
    word = SimpleNamespace(text='cap', sounds_prob=score, omitted=False, start=0.2, end=0.5,
                           phones=[SimpleNamespace(prob=p) for p in [0.98, minimum_sound, 0.98]])
    return SimpleNamespace(words=[word], audio={'speech_s': speech, 'issues': list(issues)},
                           coaching=lambda: coaching)


@pytest.mark.parametrize(('model_result', 'missing'), [
    (prediction(issues=['mostly_silence']), []),
    (prediction(score=0.76, minimum_sound=0.60, coaching=[
        {'kind': 'substitution', 'word_index': 0, 'expected_ipa': '\u00e6',
         'gate': {'candidate': '\u0259'}, 'error_prob': 0.6}]), ['cap']),
    (prediction(score=0.8, minimum_sound=0.60, coaching=[
        {'kind': 'substitution', 'word_index': 0, 'expected_ipa': '\u00e6',
         'gate': {'candidate': '\u0251'}, 'error_prob': 0.7}]), None),
    (prediction(issues=['clipped']), None),
    (prediction(speech=0), None),
])
def test_practice_only_reports_clear_evidence(model_result, missing):
    practice = PronunciadaPractice(scorer=SimpleNamespace(score=lambda *_: model_result))
    result = practice.evaluate('cap', b'checked input')
    if missing is None:
        assert result is None
    else:
        assert result['missing_words'] == missing
        assert result['assessment_type'] == 'pronunciada_word_practice'
        assert result['word_results'][0]['start_ms'] == 200


def test_practice_uses_trained_word_inference_when_zipa_cannot_decide():
    runtime = ReadingRuntime.__new__(ReadingRuntime)
    runtime.recognize_with_details = lambda *_: Recognition('')

    class Candidate:
        def evaluate(self, expected, data):
            assert (expected, data) == ('cap', b'audio')
            return {'assessment_type': 'pronunciada_word_practice'}

    zipa = SimpleNamespace(supports=lambda _: True, check=lambda *_: None)
    result = runtime.check_word_practice(b'audio', 'cap', zipa, Candidate())
    assert result['assessment_type'] == 'pronunciada_word_practice'


def test_practice_keeps_a_clear_local_sound_verdict():
    runtime = ReadingRuntime.__new__(ReadingRuntime)
    result = {'recognition_status': 'recognized', 'assessment_type': 'short_a_pronunciation'}
    zipa = SimpleNamespace(supports=lambda _: True, check=lambda *_: result)
    assert runtime.check_word_practice(b'audio', 'cap', zipa, object()) is result


def test_only_confirmation_can_come_from_trimmed_audio_and_timestamp_keeps_offset():
    pcm = np.r_[np.zeros(16000), np.full(4000, 2000), np.zeros(16000)].astype('<i2')
    data = io.BytesIO()
    with wave.open(data, 'wb') as wav:
        wav.setparams((1, 2, 16000, 0, 'NONE', ''))
        wav.writeframes(pcm.tobytes())

    class Scorer:
        second_result = prediction()

        def score(self, audio, expected):
            if isinstance(audio, bytes):
                return prediction(score=0.8, issues=['mostly_silence'])
            assert len(audio) < len(pcm)
            return self.second_result

    scorer = Scorer()
    practice = PronunciadaPractice(scorer=scorer)
    result = practice.evaluate('cap', data.getvalue())
    assert result['word_results'][0]['start_ms'] == 1040
    scorer.second_result = prediction(score=0.76, minimum_sound=0.60, coaching=[
        {'kind': 'substitution', 'word_index': 0, 'expected_ipa': '\u00e6',
         'gate': {'candidate': '\u0259'}, 'error_prob': 0.6},
    ])
    assert practice.evaluate('cap', data.getvalue()) is None
