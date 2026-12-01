from types import SimpleNamespace

import numpy as np
import pytest

from app.reading import ReadingRuntime, Recognition
from app.reading_comparison import mission_reading_decision
from app.short_a_pronunciation import compare_sounds


LINE = 'Sam has a cap. He has a map.'


def sounds(text, confidence=0.95):
    return [(character, confidence) for character in text]


@pytest.mark.parametrize(
    ('spoken', 'missing'), [
        ('sæmhəzeɪkæphihəzeɪmæp', []),
        ('▁samhasakapihasamap', []),
        ('▁saːmasakapkihasamap', None),
        ('sæmhəzeɪkəphihəzeɪmæp', ['cap']),
        ('sæmhəzeɪkæphihəzeɪmɑp', ['map']),
        ('sæmhəzeɪkæp', None),
        ('', None),
    ]
)
def test_matches_the_whole_line_and_marks_the_confident_vowel_contrast(spoken, missing):
    result = compare_sounds(LINE, sounds(spoken))
    if missing is None:
        assert result is None
    else:
        assert result['assessment_type'] == 'short_a_pronunciation'
        assert result['transcript'] == ''
        assert result['missing_words'] == missing
        assert (mission_reading_decision(result) == 'auto_pass') is (not missing)


def test_accepts_a_linking_glide_in_he_has_without_loosening_target_vowels():
    correct = compare_sounds(LINE, sounds('samasakapijasamap'))
    assert correct is not None and correct['missing_words'] == []
    assert mission_reading_decision(correct) == 'auto_pass'

    substituted = compare_sounds(LINE, sounds('samasak\u0259pijasamap'))
    assert substituted is not None and substituted['missing_words'] == ['cap']
    assert mission_reading_decision(substituted) != 'auto_pass'

    assert compare_sounds(LINE, sounds('samasakaijasamap')) is None
    assert compare_sounds(LINE, sounds('samasakapijasamab')) is None


def test_uncertain_vowel_or_unsupported_line_has_no_phonetic_verdict():
    assert compare_sounds(LINE, sounds('sæmhəzeɪkəphihəzeɪmæp', 0.7)) is None
    assert compare_sounds('We saw a cap.', sounds('wisɔəkæp')) is None
    assert compare_sounds('The map is in his bag.', sounds('ðəmæpɪzɪnhɪzbæg')) is None


@pytest.mark.parametrize('transcript', [LINE, 'Sam has a cup. He has a map.'])
def test_mission_pilot_keeps_an_unconfirmed_transcript_neutral(transcript):
    recognition = ReadingRuntime.__new__(ReadingRuntime)
    recognition.recognize_with_details = lambda *_: Recognition(transcript)
    pronunciation = SimpleNamespace(supports=lambda _: True, check=lambda *_: None)
    conventional = recognition.check(b'', LINE, 'en', None)
    assert conventional['recognition_status'] == 'recognized'
    pilot = recognition.check(b'', LINE, 'en', None, pronunciation)
    assert pilot['recognition_status'] == 'unclear'
    assert pilot['word_results'] == []


@pytest.mark.parametrize(('expected', 'spoken', 'missing'), [
    ('cap', 'kæp', []),
    ('cap', 'kəp', ['cap']),
    ('map', 'map', []),
    ('map', 'mɑp', ['map']),
    ('bag', 'baɡ', []),
    ('bag', 'bəɡ', ['bag']),
    ('cat', 'kæt', []),
    ('cat', 'kət', ['cat']),
])
def test_named_short_a_sound_contrasts_for_word_practice(expected, spoken, missing):
    result = compare_sounds(expected, sounds(spoken))
    assert result['missing_words'] == missing
    assert result['pronunciation_assessment_available'] is True


def test_word_practice_checks_sound_without_treating_transcript_as_sound_evidence():
    runtime = ReadingRuntime.__new__(ReadingRuntime)
    runtime.recognize_with_details = lambda *_: Recognition('cap')
    assert runtime.check(b'', 'cap', 'en', None)['assessment_type'] == 'reading_recognition'
    pronunciation = SimpleNamespace(supports=lambda token: token == 'cap', check=lambda *_: None)
    assert runtime.check(b'', 'cap', 'en', None, pronunciation)['recognition_status'] == 'unclear'


def test_known_line_replay_uses_the_actual_intervals_of_its_phones():
    phones = sounds('samhasakap')
    timings = [(i * 50, i * 50 + 20) for i in range(len(phones))]
    result = compare_sounds('Sam has a cap.', phones, phone_times=timings)
    rows = result['word_results']
    assert [(row['start_ms'], row['end_ms']) for row in rows] == [
        (0, 120), (150, 270), (300, 320), (350, 470),
    ]


def test_trims_only_outer_quiet_and_keeps_short_pauses_with_original_offset():
    from app.short_a_pronunciation import trim_to_voice

    voice = np.r_[np.full(1600, 3000), np.zeros(6400), np.full(1600, -4000)]
    samples = np.r_[np.zeros(48000), voice, np.zeros(32000)].astype(np.float32)
    trimmed, start = trim_to_voice(samples)
    assert start == 48000 - 8 * 320
    np.testing.assert_array_equal(trimmed, samples[start:57600 + 8 * 320])
    assert np.any(trimmed[1600:8000] == 0)
