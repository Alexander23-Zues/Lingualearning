import pytest
from fastapi import HTTPException
from app import main
from app.reading_comparison import compare_reading, mission_reading_decision
from app.tagalog_text import normalize_tagalog


def test_unconfigured_worker_rejects_requests(monkeypatch):
    monkeypatch.setattr(main.settings, 'inference_shared_secret', '')
    with pytest.raises(HTTPException) as error:
        main.authenticate(None)
    assert error.value.status_code == 503


def test_extra_words_do_not_earn_success_feedback():
    result = compare_reading('the map', 'the map is in my bag')
    assert mission_reading_decision(result) == 'teacher_review'
    assert 'review' in result['feedback']


def test_four_keeps_its_consonant_linker():
    assert normalize_tagalog('Apat ang lapis ni Ana at lima kay Luis.') == (
        'May apat na lapis si Ana at may limang lapis si Luis.')
