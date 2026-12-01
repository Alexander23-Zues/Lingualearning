"""Compare pronunciation candidates on the same teacher-labelled English WAVs.

Reports aggregate word flags and coverage. This tool never updates student records
or changes the model used in the application.
"""
import argparse
import base64
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import URLError
from urllib.request import Request, urlopen
import wave

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.benchmark_child_reading import load_corpus
from services.inference.app.reading_comparison import words


def azure_marks(expected, response):
    if response.get('RecognitionStatus') != 'Success':
        return None
    alternatives = response.get('NBest') or []
    if not alternatives:
        return None
    rows = alternatives[0].get('Words') or []
    if [words(row.get('Word', '')) for row in rows] != [[word] for word in words(expected)]:
        return None
    issues = [row.get('PronunciationAssessment', row).get('ErrorType') for row in rows]
    if any(issue not in {'None', 'Mispronunciation'} for issue in issues):
        return None
    return {index for index, issue in enumerate(issues) if issue == 'Mispronunciation'}


def azure_assess(path, audio, expected, region, key):
    with wave.open(str(path), 'rb') as clip:
        if clip.getnframes() > 30 * clip.getframerate():
            return None
    config = {'ReferenceText': expected, 'GradingSystem': 'HundredMark',
              'Granularity': 'Phoneme', 'Dimension': 'Comprehensive', 'EnableMiscue': 'True'}
    request = Request(
        f'https://{region}.stt.speech.microsoft.com/speech/recognition/conversation/'
        'cognitiveservices/v1?language=en-US&format=detailed',
        data=audio, headers={'Ocp-Apim-Subscription-Key': key,
                             'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
                             'Pronunciation-Assessment': base64.b64encode(json.dumps(config).encode()).decode()},
    )
    with urlopen(request, timeout=20) as response:
        return azure_marks(expected, json.load(response))


def pronunciada_marks(expected, result):
    target = words(expected)
    if [words(word.text) for word in result.words] != [[word] for word in target]:
        return None
    audio = result.audio or {}
    if (audio.get('speech_s', 0) < 0.16
            or set(audio.get('issues', [])) - ({'mostly_silence'} if len(target) == 1 else set())):
        return None
    return {index for index, word in enumerate(result.words) if word.omitted} | {
        item['word_index'] for item in result.coaching()
        if item['kind'] in {'mispronounced_word', 'missing_word'}
        and type(item.get('word_index')) is int and 0 <= item['word_index'] < len(target)
    }


def openpronounce_marks(expected, result):
    target = words(expected)
    rows = result.get('differences', {}).get('words', [])
    if not result.get('reliable') or [words(row['word']) for row in rows] != [[word] for word in target]:
        return None
    return {index for index, row in enumerate(rows) if row.get('missing') or row.get('mispronounced')}


def phonoryx_marks(expected, response, cutoff):
    if (len(words(expected)) != 1 or words(response.get('text', '')) != words(expected)
            or response.get('overall_score_status') != 'experimental_word_accuracy'):
        return None
    score = response.get('overall_score')
    if type(score) not in {int, float} or not math.isfinite(score) or not 0 <= score <= 100:
        return None
    return {0} if score < cutoff else set()


def phonoryx_assess(path, expected, executable, model_root, cutoff):
    if len(words(expected)) != 1:
        return None
    process = subprocess.run(
        [str(executable), '--audio', str(path), '--text', expected, '--device', 'cpu',
         '--model-dir', str(model_root / 'models/SenseVoiceSmall'),
         '--phone-checkpoint', str(model_root / 'checkpoints/pilot-phone.pt'),
         '--context-checkpoint', str(model_root / 'checkpoints/context-v1.pt')],
        cwd=model_root, capture_output=True, text=True, encoding='utf-8', errors='replace',
        env={**os.environ, 'PYTHONIOENCODING': 'utf-8'}, timeout=120, check=True,
    )
    output = process.stdout.strip()
    record = output if output.startswith('{') else output[output.rfind('\n{') + 1:]
    return phonoryx_marks(expected, json.loads(record), cutoff)


def candidate_metrics(observations):
    correct = false = missed = assessed = withheld_flags = 0
    for expected, predicted in observations:
        if predicted is None:
            withheld_flags += len(expected)
            continue
        assessed += 1
        correct += len(expected & predicted)
        false += len(predicted - expected)
        missed += len(expected - predicted)
    total = len(observations)
    return {'recordings': total, 'assessed': assessed, 'withheld': total - assessed,
            'coverage': assessed / total if total else None,
            'correct_flags': correct, 'false_flags': false, 'missed_flags': missed,
            'flags_in_withheld': withheld_flags,
            'precision': correct / (correct + false) if correct + false else None,
            'recall': correct / (correct + missed) if correct + missed else None}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--labels', type=Path, required=True)
    parser.add_argument('--audio-root', type=Path, required=True)
    parser.add_argument('--zipa-model', type=Path)
    parser.add_argument('--pronunciada', action='store_true',
                        help='Use the locally installed Pronunciada model and its coaching flags.')
    parser.add_argument('--openpronounce-model', type=Path,
                        help='Use an installed OpenPronounce package and local English phoneme checkpoint.')
    parser.add_argument('--phonoryx-exe', type=Path)
    parser.add_argument('--phonoryx-root', type=Path)
    parser.add_argument('--phonoryx-cutoff', type=float)
    parser.add_argument('--azure', action='store_true',
                        help='Use Azure only for rows with external_processing_approved=true.')
    args = parser.parse_args()
    if args.labels.resolve().is_relative_to(ROOT) or args.audio_root.resolve().is_relative_to(ROOT):
        parser.error('Keep audio and labels in a private folder outside the repository.')
    candidates = {}
    if args.zipa_model:
        from services.inference.app.short_a_pronunciation import ShortAPronunciation
        zipa = ShortAPronunciation(args.zipa_model.resolve())

        def assess_zipa(path, audio, target):
            result = zipa.check(audio, target) if zipa.supports(target) else None
            if not result or result['recognition_status'] != 'recognized':
                return None
            return {index for index, word in enumerate(result['word_results']) if not word['correct']}

        candidates['zipa'] = assess_zipa
    if args.pronunciada:
        from pronunciada import Scorer

        scorer = Scorer('en', precision='int8', threads=2, prosody=False, cache_size=1)
        candidates['pronunciada'] = lambda path, audio, target: pronunciada_marks(target, scorer.score(audio, target))
    if args.openpronounce_model:
        os.environ['HF_HUB_OFFLINE'] = '1'
        os.environ['TRANSFORMERS_OFFLINE'] = '1'
        os.environ['USE_TF'] = '0'
        os.environ['OPENPRONOUNCE_DEVICE'] = 'cpu'
        os.environ['OPENPRONOUNCE_PHONEME_MODEL'] = str(args.openpronounce_model.resolve(strict=True))
        import numpy as np
        from openpronounce import assess

        def assess_openpronounce(path, audio, target):
            with wave.open(str(path), 'rb') as clip:
                samples = np.frombuffer(clip.readframes(clip.getnframes()), dtype='<i2').astype('float32') / 32768
            result = assess(samples, target, lang='en', acoustic=False, transcription=False, prosody=False)
            return openpronounce_marks(target, result)

        candidates['openpronounce'] = assess_openpronounce
    if args.phonoryx_exe or args.phonoryx_root or args.phonoryx_cutoff is not None:
        if (not args.phonoryx_exe or not args.phonoryx_root or args.phonoryx_cutoff is None
                or not 0 < args.phonoryx_cutoff < 100):
            parser.error('Supply a separate Phonoryx executable, model folder, and a preset cutoff between 0 and 100.')
        executable = args.phonoryx_exe.resolve(strict=True)
        model_root = args.phonoryx_root.resolve(strict=True)
        candidates['phonoryx'] = lambda path, audio, target: phonoryx_assess(
            path, target, executable, model_root, args.phonoryx_cutoff,
        )
    if args.azure:
        region = os.getenv('AZURE_SPEECH_REGION', '')
        key = os.getenv('AZURE_SPEECH_KEY', '')
        if not key or not re.fullmatch(r'[a-z0-9]{2,24}', region):
            parser.error('Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION for the optional Azure comparison.')
        candidates['azure_en_us'] = lambda path, audio, target: azure_assess(path, audio, target, region, key)
    if not candidates:
        parser.error('Choose at least one pronunciation candidate.')

    recordings = load_corpus(args.labels, args.audio_root)
    for row, _ in recordings:
        flags = row.get('teacher_flagged_positions')
        if (not isinstance(flags, list)
                or any(type(item) is not int or not 0 <= item < len(words(row['expected_text'])) for item in flags)
                or len(set(flags)) != len(flags)):
            parser.error('Each label needs teacher_flagged_positions as unique zero-based word positions.')

    evidence = {name: [] for name in candidates}
    errors = dict.fromkeys(candidates, 0)
    for row, path in recordings:
        audio = path.read_bytes()
        if hashlib.sha256(audio).hexdigest() != row['audio_sha256']:
            parser.error('A WAV changed after preflight. Recheck its labels and start again.')
        for name, assess in candidates.items():
            prediction = None
            if name != 'azure_en_us' or row.get('external_processing_approved') is True:
                try:
                    prediction = assess(path, audio, row['expected_text'])
                except (URLError, subprocess.SubprocessError, OSError, ValueError, KeyError, TypeError):
                    errors[name] += 1
            evidence[name].append((set(row['teacher_flagged_positions']), prediction))
    report = {name: {**candidate_metrics(results), 'engine_errors': errors[name]}
              for name, results in evidence.items()}
    print(json.dumps({'language': 'en', 'candidates': report}, indent=2))


if __name__ == '__main__':
    main()
