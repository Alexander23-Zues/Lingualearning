"""English evidence supports a teacher decision; it never creates an activity grade."""
import re
from datetime import date,datetime,timezone,timedelta
DIFFICULTIES=('beginner','intermediate','advanced')
RECOMMENDATIONS={'Low Emerging Reader':'beginner','High Emerging Reader':'beginner','Developing Reader':'intermediate','Transitioning Reader':'advanced','Reading At Grade Level':'advanced','Other / teacher review':None}
OBSERVATION_LIMITS = {
    'words_attempted': (1, 1000), 'miscues': (0, 1000), 'seconds': (1, 1800),
    'comprehension_correct': (0, 20), 'comprehension_total': (1, 20),
}


def validate_observation(value):
    if not isinstance(value, dict) or not set(value) <= {'passage', *OBSERVATION_LIMITS}:
        raise ValueError('Use only the passage and observed reading counts.')
    passage = value.get('passage')
    if not isinstance(passage, str) or not 1 <= len(passage.strip()) <= 120:
        raise ValueError('Enter the passage title or assessment form.')
    for key, bounds in OBSERVATION_LIMITS.items():
        if key in value and (type(value[key]) is not int or not bounds[0] <= value[key] <= bounds[1]):
            raise ValueError('Use whole numbers in the allowed range for observed reading.')
    oral = {'words_attempted', 'miscues', 'seconds'}
    comprehension = {'comprehension_correct', 'comprehension_total'}
    if (value.keys() & oral and not oral <= value.keys()) or (value.keys() & comprehension and not comprehension <= value.keys()):
        raise ValueError('Complete all oral reading counts or both comprehension counts.')
    if not (value.keys() & oral or value.keys() & comprehension):
        raise ValueError('Enter oral reading counts, comprehension counts, or both.')
    if value.get('miscues', 0) > value.get('words_attempted', 0) or value.get('comprehension_correct', 0) > value.get('comprehension_total', 0):
        raise ValueError('Errors and correct answers cannot be greater than their totals.')
    return {**value, 'passage': passage.strip()}


def mission_difficulty(index,count):return DIFFICULTIES[min(2,max(0,index*3//max(1,count)))]
def validate_english_assessment(data):
 def require(ok,message):
  if not ok:raise ValueError(message)
 require(isinstance(data,dict) and not set(data)-{'source_key','source_title','language','assessment_date','reading_profile','notes','observation'},'Use only English assessment evidence fields.')
 require(isinstance(data.get('source_key'),str) and re.fullmatch(r'[a-zA-Z0-9:_-]{1,100}',data['source_key']),'Enter a source key.')
 require(isinstance(data.get('source_title'),str) and 3<=len(data['source_title'].strip())<=180,'Enter the actual English assessment source.')
 require(data.get('language')=='en' and data.get('reading_profile') in RECOMMENDATIONS,'Use the separate English assessment category.')
 require(isinstance(data.get('notes',''),str) and len(data.get('notes',''))<=1000,'Notes are too long.')
 require(isinstance(data.get('assessment_date'),str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}',data['assessment_date']),'Enter an assessment date.')
 require(date.fromisoformat(data['assessment_date'])<=datetime.now(timezone(timedelta(hours=8))).date(),'Use the date the assessment was actually taken.')
 observation = validate_observation(data['observation']) if 'observation' in data else None
 return {**data, **({'observation': observation} if observation else {}),
         'schema_version':2 if observation else 1,'recommended_difficulty':RECOMMENDATIONS[data['reading_profile']],'requires_teacher_confirmation':True}
