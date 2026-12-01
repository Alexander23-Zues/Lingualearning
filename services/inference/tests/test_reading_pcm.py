import io
import struct
import wave
from types import SimpleNamespace

import numpy as np

import pytest

from app.reading import ReadingRuntime, Recognition, reduce_steady_noise
from app.reading_comparison import compare_reading, mission_reading_decision


def test_whole_line_mistranscription_does_not_mark_every_word_wrong():
    result = compare_reading('Sam has a cap. He has a map.', 'Saam hasakab, hiha samab.')
    assert result['recognition_status'] == 'unclear'
    assert result['speech_detected'] is True
    assert result['word_results'] == result['missing_words'] == []
    assert mission_reading_decision(result) == 'teacher_review'


def test_exact_merged_words_count_as_read():
    result = compare_reading('Sam has a cap. He has a map.', 'Samhasa cap. Hehasamap.')
    assert [row['correct'] for row in result['word_results']] == [True] * 8
    assert mission_reading_decision(result) == 'auto_pass'


def test_spacing_normalization_preserves_a_clear_short_vowel_substitution():
    result = compare_reading('Sam has a cap. He has a map.', 'Samhasa cap. He has a mop.')
    assert result['missing_words'] == ['map']
    assert result['extra_words'] == ['mop']
    assert mission_reading_decision(result) == 'teacher_review'


def test_sparse_matches_do_not_mark_the_rest_of_the_line_wrong():
    result = compare_reading('Sam has a cap. He has a map.', 'Sama suck up. He has some up.')
    assert result['recognition_status'] == 'unclear'
    assert result['word_results'] == result['missing_words'] == []


@pytest.mark.parametrize(
    ('second_sentence', 'expected_status', 'missing', 'passes'),
    [('He has a map.', 'recognized', [], True),
     ('He has a mop.', 'recognized', ['map'], False),
     ('', 'unclear', [], False)],
)
def test_split_recording_checks_each_sentence_without_changing_the_mission_score(
    second_sentence, expected_status, missing, passes
):
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as wav:
        wav.setparams((1, 2, 16000, 0, 'NONE', ''))
        wav.writeframes(struct.pack('<4h', 100, 200, 300, 400))

    def transcribe(fragment, language):
        assert language == 'en'
        with wave.open(io.BytesIO(fragment), 'rb') as clip:
            assert clip.getnframes() == 2
            first_sample = struct.unpack('<h', clip.readframes(1))[0]
        return Recognition('Sam has a cap.' if first_sample == 100 else second_sentence)

    runtime = ReadingRuntime.__new__(ReadingRuntime)
    runtime.recognize_with_details = transcribe
    part = 'Sam has a cap. He has a map.'
    result = runtime.check(buffer.getvalue(), part, 'en', '2')
    assert result['recognition_status'] == expected_status
    assert result['missing_words'] == missing
    assert result['expected_word_count'] == 8
    assert (mission_reading_decision(result) == 'auto_pass') is passes
    if not second_sentence:
        assert result['unclear_sentence'] == 2
    with pytest.raises(ValueError, match='Record each sentence again.'):
        runtime.check(buffer.getvalue(), part, 'en', '4')


def test_feedback_and_mission_agree_when_extra_words_need_review():
    result = compare_reading('The small bird is blue.', 'The small bird is blue. A dog is jumping.')
    assert result['missing_words'] == []
    assert mission_reading_decision(result) == 'teacher_review'
    assert 'needs review' in result['feedback']


def test_reading_passes_validated_pcm_directly_to_whisper():
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        wav.writeframes(struct.pack("<hhh", -32768, 0, 16384))

    def transcribe(samples, **options):
        assert samples.dtype == np.float32
        np.testing.assert_array_equal(samples, [-1, 0, 0.5])
        assert options["language"] == "tl"
        return [SimpleNamespace(text=" Magandang umaga. ", avg_logprob=-0.3)], None

    runtime = ReadingRuntime.__new__(ReadingRuntime)
    runtime.model = SimpleNamespace(transcribe=transcribe)
    assert runtime.recognize(buffer.getvalue(), "fil") == "Magandang umaga."


def test_digital_silence_skips_recognition_and_has_no_word_results():
    from app.reading import compare_reading

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        wav.writeframes(bytes(64000))
    runtime = ReadingRuntime.__new__(ReadingRuntime)
    result = compare_reading("Magandang umaga.", runtime.recognize(buffer.getvalue(), "fil"))
    assert result['speech_detected'] is False
    assert result['word_results'] == result['missing_words'] == []


def test_wav_duration_allows_forty_five_seconds_but_rejects_longer_audio():
    import pytest
    from app.reading import validate_wav

    def clip(frames):
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as wav:
            wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
            wav.writeframes(bytes(frames * 2))
        return buffer.getvalue()

    assert validate_wav(clip(720000)) == 45
    with pytest.raises(ValueError, match='45 seconds'):
        validate_wav(clip(720001))


def test_steady_noise_is_reduced_without_cutting_quiet_speech_or_pauses():
    time = np.arange(24000) / 16000
    fan = (0.02 * np.sin(2 * np.pi * 125 * time)).astype(np.float32)
    voice = np.zeros_like(fan)
    voice[6000:16000] = 0.05 * np.sin(2 * np.pi * 440 * time[6000:16000])
    filtered = reduce_steady_noise(fan + voice)
    assert filtered.shape == voice.shape
    assert np.std(filtered[:5500]) < 0.65 * np.std(fan[:5500])
    assert np.dot(filtered, voice) / np.dot(voice, voice) > 0.9
    np.testing.assert_array_equal(reduce_steady_noise(voice), voice)


def test_unclear_words_do_not_produce_results_even_when_the_transcript_matches():
    from app.reading import compare_reading

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        wav.writeframes(struct.pack("<hhh", -32768, 0, 16384))
    runtime = ReadingRuntime.__new__(ReadingRuntime)
    runtime.model = SimpleNamespace(transcribe=lambda *args, **kwargs: (
        [SimpleNamespace(text="A dog", avg_logprob=-1.4)], None))
    recognition = runtime.recognize_with_details(buffer.getvalue(), "en")
    result = compare_reading("A dog", recognition.transcript, unclear=recognition.unclear)
    assert result['recognition_status'] == 'unclear'
    assert result['transcript'] == ''
    assert result['word_results'] == result['missing_words'] == []


def test_word_times_are_attached_only_to_aligned_words():
    result = compare_reading(
        "The map is here.", "The mop is here.",
        spoken_times=[(0.1, 0.2), (0.3, 0.6), (0.7, 0.8), (0.9, 1.3)],
    )
    rows = result['word_results']
    assert rows[0]['start_ms'] == 100
    assert rows[1]['correct'] is False and 'start_ms' not in rows[1]
    assert rows[3]['end_ms'] == 1300


def test_merged_spoken_words_share_a_span_without_inventing_word_times():
    result = compare_reading(
        "Sam has a cap.", "Samhasa cap.",
        spoken_times=[(0.1, 0.65), (0.7, 1.0)],
    )
    assert all('start_ms' not in row for row in result['word_results'][:3])
    assert result['word_results'][-1]['start_ms'] == 700
