from scripts.benchmark_pronunciation_candidates import (
    azure_marks,
    candidate_metrics,
    openpronounce_marks,
    phonoryx_marks,
)


def test_azure_keeps_word_positions_and_rejects_a_partial_alignment():
    row = lambda word, issue: {'Word': word, 'PronunciationAssessment': {'ErrorType': issue}}
    words = [row('A', 'None'), row('cap', 'Mispronunciation'), row('and', 'None'), row('a', 'None'), row('cap', 'None')]
    response = {'RecognitionStatus': 'Success', 'NBest': [{'Words': words}]}
    assert azure_marks('A cap and a cap.', response) == {1}
    words.pop(1)
    assert azure_marks('A cap and a cap.', response) is None


def test_phonoryx_never_turns_a_withheld_score_into_a_word_mark():
    withheld = {'text': 'cap', 'overall_score_status': 'withheld_sequence_review', 'overall_score': None}
    scored = {'text': 'cap', 'overall_score_status': 'experimental_word_accuracy', 'overall_score': 48}
    assert phonoryx_marks('cap', withheld, 60) is None
    assert phonoryx_marks('cap', scored, 60) == {0}
    assert phonoryx_marks('map', scored, 60) is None


def test_candidate_report_keeps_missing_coverage_separate_from_accuracy():
    result = candidate_metrics([({1}, {0, 1}), (set(), None), ({2}, set()), (set(), set())])
    assert result == {'recordings': 4, 'assessed': 3, 'withheld': 1, 'coverage': 0.75,
                      'correct_flags': 1, 'false_flags': 1, 'missed_flags': 1,
                      'flags_in_withheld': 0, 'precision': 0.5, 'recall': 0.5}


def test_openpronounce_keeps_exact_positions_and_withholds_unreliable_results():
    reading = {
        'reliable': True,
        'differences': {'words': [
            {'word': 'cap', 'mispronounced': False}, {'word': 'cap', 'mispronounced': True},
        ]},
    }
    assert openpronounce_marks('Cap, cap.', reading) == {1}
    assert openpronounce_marks('Cap, map.', reading) is None
    assert openpronounce_marks('Cap, cap.', {**reading, 'reliable': False}) is None
