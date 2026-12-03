# AI integration: implementation and operations

This extends the existing Flutter, FastAPI and Supabase application. Only
Administrator and Educator have accounts. Children continue using adult-opened
scoped sessions. Existing lessons, grading, routes, and stored records are retained.

Backup branch: `backup/ai-integration-20261101`. The current uncommitted changes
were also captured before edits under `.preview/ai-backup-20261101/`: a binary Git
patch, untracked source archive, and manifest. The branch alone points to the
previous committed HEAD; the patch/archive preserve the pre-existing dirty work.

## Added and changed files

| Area | Files |
|---|---|
| Private inference | `services/inference/app/main.py`, `translation_runtime.py`, `reading.py`, inference `pyproject.toml` |
| Protected API | `services/api/app/ai_routes.py`, `ai_body_limit.py`, `main.py`, `models.py`, `security.py` |
| Training/model tools | `ml/scripts/bootstrap_pretrained.py`, `download_upstream.py`, `train_pair.py`, `training_worker.py`, `evaluate_package.py`; existing `train.py` now enables fp16 only with CUDA |
| Flutter | `reading_practice_page.dart`, `ai_management_page.dart`, `core/audio/reading_wav.dart`, `memory_audio*.dart`; existing translator, reader, API client, pronunciation service and workspace navigation |
| Android | Microphone permission in `AndroidManifest.xml`; memory-backed playback channel in `MainActivity.kt` |
| Database | `supabase/migrations/20261101050836_ai_integration.sql` |
| Tests | `services/api/tests/test_ai_workflows.py`, `ml/tests/test_ai_runtime.py`, `test_download_upstream.py`, `services/inference/tests/test_service_contract.py`, `apps/linguakids_app/test/ai_features_test.dart`; actual-page renderer `tool/render_ai_pages.dart` |
| Configuration | `.env.example`, Flutter pubspec/lock, `ml/requirements-training.txt`, `.gitignore`, `scripts/start_api.ps1` (scoped local restart) |
| Results | `docs/ai-baseline-smoke-review.md`, `docs/ai-baseline-smoke-results.json`, `docs/test-results.md` |

## Install

From the repository root, create a dedicated Python environment so existing global
packages are not replaced. The requirements use the existing project's pinned
versions; speech recognition and Marian tokenization are added to inference.

```powershell
python -m venv .tools/ai-venv
.tools/ai-venv/Scripts/python.exe -m pip install -r requirements.txt
.tools/ai-venv/Scripts/python.exe -m pip install -e services/inference
.tools/ai-venv/Scripts/python.exe -m pip install -r ml/requirements-training.txt
& .tools/ai-venv/Scripts/Activate.ps1
```

Activate this environment in each service/worker shell, or replace `python` in
the commands below with `.tools/ai-venv/Scripts/python.exe`. Installing packages
in a virtual environment and then launching a different system interpreter will
not use those packages. The training requirements explicitly pin PyArrow 21.0.0
to avoid incompatible older Arrow installations.

Install Flutter dependencies in `apps/linguakids_app` using the existing SDK:

```powershell
flutter pub get
```

`record` 7.1.2 is the only added direct Flutter dependency. Replay uses the existing
web package and an Android MediaDataSource rather than writing recordings to disk.
Android recording requires runtime microphone permission and Android API 23 or
newer. Production web recording requires HTTPS; browsers also permit localhost.

## Environment variables

Use the existing ignored `.env`; do not commit credentials or copy private values
into Flutter or a `--dart-define`. Required server variables:

| Variable | Use |
|---|---|
| `SUPABASE_URL` | Existing project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Token validation/scoped child RPCs |
| `SUPABASE_SECRET_KEY` | Worker only: claim/update training jobs; never sent to Flutter |
| `INFERENCE_BASE_URL` | Private service, normally `http://127.0.0.1:8001` |
| `INFERENCE_SHARED_SECRET` | Long random backend-to-inference credential |
| `MODEL_PACKAGE_PATH` | Initially mounted verified translation package |
| `MODEL_PACKAGE_ROOT` | Locally mounted immutable releases, indexed by model version |
| `TRAINING_BASE_PACKAGE_PATH` | Verified local Marian foundation pair for the worker; defaults to `services/inference/models/opus-baseline-v1` |
| `READING_MODEL_PATH` | Locally downloaded Faster-Whisper directory |
| `SHORT_A_MODEL_PATH` | Optional local ZIPA-CR Small directory with `model.int8.onnx` and `tokens.txt` for the Grade 1 short-a mission pilot |
| `INFERENCE_CONCURRENCY` | Bounded CPU/GPU tasks, default 1 |
| `INFERENCE_TIMEOUT_SECONDS` | Translation timeout, default 18; recognition allows 60 seconds |
| `CORS_ORIGINS` | JSON list of approved Flutter web origins |

The optional pilot checks the two sentences beginning “Sam has a cap” in the
Grade 1 mission, including separate sentence recordings. It highlights confident
short-a vowel substitutions inline. An inconclusive sound check earns no credit.
The ZIPA model is optional and the speech service falls back to Whisper if the
model files are absent or cannot be loaded.

Use the CC BY 4.0 [ZIPA-CR Small 300k model files](https://huggingface.co/anyspeech/zipa-small-crctc-300k/tree/2f458a4dd4102d49d2c7e54d9ccf69c660866256)
from Zhu et al. ([ZIPA paper](https://aclanthology.org/2025.acl-long.961/)).
Set `SHORT_A_MODEL_PATH` to the folder containing both files and restart the
inference service. `/health` reports `short_a_ready` when the model loaded.

Paths are relative to the process working directory. Run commands below from the
repository root. `API_BASE_URL` supplied to Flutter is public configuration only.
Use `http://10.0.2.2:8010` on the Android emulator. A physical device needs the
developer computer's LAN address, a reachable local API binding, and an appropriate
debug-only network configuration or HTTPS. Keep Supabase/inference credentials on
the backend. Do not expose the inference or worker directly to device clients.

## Models and evaluation

Translation uses two upstream Apache-2.0 Marian checkpoints:

- [Helsinki-NLP/opus-mt-en-tl](https://huggingface.co/Helsinki-NLP/opus-mt-en-tl)
- [Helsinki-NLP/opus-mt-tl-en](https://huggingface.co/Helsinki-NLP/opus-mt-tl-en)

Application language codes remain `en` and `fil`. `tl` is used only at the model
boundary. The existing verified mT5 package format remains supported.

```powershell
python -m ml.scripts.bootstrap_pretrained --output services/inference/models/opus-baseline-v1 --reading-output services/inference/models/whisper-tiny
```

For Hub-transfer problems, add `--direct-download`. This streams from the same
allowlisted official repositories, pins the revision, and checks upstream sizes
and LFS SHA-256 values. Interrupted range transfers can reuse candidate bytes, but
the full official checksum must pass before an artifact is accepted. A corrupt
partial is discarded and must be downloaded again. Run only one downloader per
destination. Packages have per-file checksums. No remote model code runs.

```powershell
python -m ml.scripts.evaluate_package --package services/inference/models/opus-baseline-v1 --test-csv ml/data/classroom_smoke_test.csv --output ml/outputs/baseline-smoke.json
```

This produces real BLEU/chrF, latency and output samples in both directions.
The supplied 15 original classroom pairs are a **smoke test only**, not a
representative benchmark or a sufficient fine-tuning corpus. They do not establish
translation quality across Grades 1–6 or guarantee exclusion from upstream data.
Use a larger reviewed held-out corpus and qualified human review before deployment.
Never copy upstream published benchmark scores into this project's evaluation.
The actual local measurements and all 30 outputs are recorded in
[the baseline smoke-test review](ai-baseline-smoke-review.md). They are not
production approval or percentage accuracy.

Speech recognition uses [Faster-Whisper](https://github.com/SYSTRAN/faster-whisper)
with a multilingual `Systran/faster-whisper-tiny` checkpoint for CPU testing. Tiny
can miss words, especially in children's speech, noise or Filipino recordings.
Reading comparison reports recognized, missed, and extra words; it does not report
pronunciation accuracy. Advanced phoneme assessment is **not implemented**.

For a local private runtime check, point `MODEL_PACKAGE_PATH` in the ignored
`.env` to `services/inference/models/opus-baseline-v1` after preparing the package.
Public app translation still requires a reviewed active registry entry. The
private `/health` response reports translation `ready` and independent
`reading_ready` flags. Backend credentials are configured locally; no model
credential is included in either Flutter build.

## Database deployment

The owner approved `20261101050836_ai_integration.sql` and it was applied to the
existing Linguakids project (`jdtgakguokulcuirnzkw`). The applied file's SHA-256 is
`28e5382b5dde066a8a58c486670ac0bd221913299ba23545672a157c4f32781e`.
It adds three RLS-protected tables:

- `ai_translation_history`: opt-in, adult-owned text history.
- `ai_reading_attempts`: opt-in adult word counts; no audio/transcript/child identity.
- `ai_training_jobs`: frozen reviewed text, queue state, real worker progress,
  metrics, artifact metadata, and errors; administrator access only.

Existing workspace records remain the dataset metadata/review source. Existing
`model_versions` and `model_evaluations` remain the registry. Two existing model
foreign keys become nullable **only for explicitly marked upstream imports**, so
pretrained checkpoints do not require inventing a local training run or dataset.
The registration RPC requires pinned upstream provenance, measured evaluations
for both directions, and substantive review notes. Existing approval/activation/
rollback RPCs remain responsible for deployment permissions. The active-model RPC
also returns the manifest checksum to the trusted inference gateway.

No production rows are deleted, renamed or replaced. A service-role-only claim RPC
uses `FOR UPDATE SKIP LOCKED` and a worker lease; ordinary clients cannot update
progress, metrics, or run status.

Live catalog checks confirm RLS is enabled on all three tables, adult-owned
history/reading policies, and administrator-only job policies. Privilege checks
confirm anonymous users cannot read history or reading records; neither anonymous
nor authenticated clients can claim jobs; only the service role can claim them;
authenticated clients cannot update training progress/metrics. These are live
structural checks, not a completed two-account browser exercise. No production
fixtures or fabricated model records were created.

Security advisors report the four existing private default-deny table notices and
the existing [disabled leaked-password protection setting](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
This integration did not change Auth settings.

## Run services

```powershell
python -m uvicorn services.inference.app.main:app --host 127.0.0.1 --port 8001
python -m uvicorn services.api.app.main:app --host 127.0.0.1 --port 8010
scripts/start_training_worker.ps1 -CheckOnly
scripts/start_training_worker.ps1
```

Use the project's existing app launcher for connected Flutter. Run
`scripts/start_api.ps1 -Restart` to restart this project's local API after adding
routes. The private service must remain private in hosted
deployment. Use one bounded worker per intended training device. CPU fine-tuning
is supported but can be slow; CUDA enables fp16. No cloud GPU is provisioned or
charged by these commands.

The launcher checks the dedicated Python environment, both local foundation
models and their checksums, the backend credential, queue access and published
dataset candidates before claiming a job. A failed check stops with an actionable
reason. `-CheckOnly` never claims or starts a job. `-Once` processes at most one
queued job. Set the private worker credential in the ignored `.env`, never in
Flutter or chat. The Python worker can also be run directly with
`python -m ml.scripts.training_worker` in the configured environment.

Use `scripts/start_training_worker.ps1 -Background` to leave the worker running
while using the admin page. The launcher records its process ID and local logs in
`.preview/`, reuses an already running project worker, and passes no key on the
command line. Modern `sb_secret_` keys travel only on the `apikey` header;
`Authorization: Bearer` remains reserved for user/legacy JWTs, following the
[official key guidance](https://supabase.com/docs/guides/getting-started/api-keys#known-limitations).
Queue snapshots retain attribution and development/classroom review scope in the
trained package's frozen dataset manifest.

Public development input is documented in
[the dataset README](../ml/data/public/README.md). The attributed CSVs and
reproduction scripts are in the repository; model weights and raw downloads are
ignored. A small local pilot can run without the live worker credential, using
the commands in [the training README](../ml/README.md). It does not approve the
dataset, create a completed queue record, or activate a production model.

For an optional GPU worker, use a machine you control, install a matching CUDA
PyTorch build using the [official installation selector](https://pytorch.org/get-started/locally/),
then run the same worker with its backend-only environment and persistent output
directory. The web/API process never starts or purchases a GPU instance.

## Administrator workflow

1. Open **Translation Datasets**; import CSV, review duplicates/conflicts and
   provenance, and approve a sufficiently large dataset. Never include child audio.
2. Open **AI Management**. Select the approved dataset and press **Start Training**.
   This queues a frozen dataset; it does not launch training in a web request.
3. Start the separate worker. Refresh the job status to inspect actual trainer
   steps, epochs, loss and evaluation results. Queued jobs have no fabricated progress.
4. Worker outputs are under `ml/outputs/jobs/<job-id>/`, including a private log,
   immutable package, held-out CSV, evaluation JSON and human-review samples.
5. Host/mount the artifact, import its actual manifest and evaluation report in
   **Model Registry**, review samples, approve, then activate. For an upstream
   baseline use **Register evaluated pretrained model** in AI Management; it does
   not create a fake local training run.
6. Mount each approved package under `MODEL_PACKAGE_ROOT/<model-version>/`.
   Version changes reload only verified local artifacts; no arbitrary artifact URL
   is fetched by inference. Existing rollback selects the previous version.

Jobs default to the two reviewed OPUS-MT checkpoints. Training/evaluation is real
Python code, not a UI simulation. A completed run still requires human review and
artifact deployment. Stale worker leases fail visibly instead of showing success.

## Educator and child workflows

- Translator retains the existing screen and endpoint. **Save my translation
  history** is optional and off by default. History is scoped to the adult account.
- **Reading Practice** records at most 30 seconds of mono PCM16, 16 kHz audio,
  supports replay/retry/listen-again, and displays supportive recognition feedback.
- **Practice reading** in lesson/story readers opens the same activity with that
  page's bilingual text. Child requests use the scoped session token, not an adult
  JWT. Child recordings/transcripts are never persisted by these endpoints.
- Recording only starts after an explicit button press and microphone permission.
  The API bounds uploads before multipart parsing; invalid WAV formats are rejected.

## API and test commands

New authenticated endpoints: `GET /v1/ai/history`, `GET /v1/ai/jobs`,
`POST /v1/ai/jobs`, `POST /v1/ai/reading`. Scoped child endpoint:
`POST /v1/ai/student-reading`. Audio uses multipart `audio`, `expected_text`,
`language`; child requests add `student_token`. `save_attempt=true` is adult-only
and stores counts. The existing `/v1/translation` adds optional `save_history`.

```powershell
python -m pytest tests -q  # run in services/api
$env:PYTHONPATH = "$PWD;$PWD/ml"
python -m pytest ml/tests -q  # run at repository root
flutter test --no-pub  # run in apps/linguakids_app
flutter build web --no-pub
flutter build apk --debug --no-pub
```

Actual run results and remaining hardware/model checks are recorded separately in
`docs/test-results.md`. Do not infer a completed fine-tuning run, live RLS success,
usable translation model or successful microphone recording merely from unit tests.

## Current completion limits

Translation and speech packages have been downloaded, checksum-verified and
executed on CPU. Reading practice, optional history/counts, the administrator job
queue, dataset review links and model-management integration are implemented.
The approved schema is live. No new account role was introduced.

The pretrained package has not been registered or activated in the production
registry. Classroom deployment still needs a larger reviewed evaluation corpus,
educator review, an artifact URI and a reachable private inference host configured
for that deployment. The connected translator deliberately reports unavailable
until an approved model is active and mounted.

A real local development fine-tuning run completed on 2026-11-02: one CPU epoch
per direction on 192 attributed Tatoeba pairs, with separate 154/19/19 splits.
The model and real checkpoints are saved locally. See
[the measured pilot results and sample review](ai-development-pilot-review.md).
Despite higher scores on 19 test pairs, preliminary output review found severe
mistranslations. This candidate is not approved for classroom deployment.

The private worker credential has now been validated, the attributed development
dataset is available for training in the administrator workspace, and the worker
has completed a real live queue job. See
[verified live training results](ai-live-training-review.md). This completes
development queue/worker execution, not classroom quality approval. The candidate
still has severe mistranslations and remains outside production activation.

Physical microphone/replay, Android compilation and native Filipino speech/TTS
checks remain pending: there is no Android SDK/device here and only an English
system voice is installed. Advanced phoneme-level pronunciation assessment remains
unimplemented; speech word matching is explicitly reading recognition.

## Mission pronunciation practice and evaluation

- A flagged word opens a short listening and recording activity using the current lesson vocabulary for any available Filipino clue. Its recording check is separate from mission completion. Word playback follows the time ranges returned by Whisper or the local ZIPA pilot. Unclear audio gets a retry cue.
- The optional ZIPA sound check covers the known Grade 1 Short a lines and the practice targets **cap**, **map**, **bag**, and **cat**. Other checks use recognized words. The classroom report keeps its existing word flags from usable mission checks.
- Model candidates are compared outside the classroom workflow. The comparison accepts the same private English WAV labels as the child-reading benchmark plus a teacher's zero-based `teacher_flagged_positions` list. It reports precision, recall, coverage, and recording counts where a score was withheld. Calibrate cutoffs on different speakers from the final evaluation set.
- Use `python scripts/benchmark_pronunciation_candidates.py --help` for the local ZIPA, separate Phonoryx installation, and optional Cadence-style Azure Speech comparison. Phonoryx's experimental score is limited to single English words. Azure uses its supported English locale and only submits rows explicitly marked `external_processing_approved: true` when `--azure` is selected.

References for the lesson workflow and timing are [MYNAH](https://github.com/Rishiii57/Wispr-hackathon), [Estonian Reading Tracker](https://github.com/Danbog32/estonian-reading-tracker), and [AR.AI ReadingTutor PH](https://github.com/kacastle/AR.AI). Candidate documentation is available from [Cadence](https://github.com/jfhack/cadence), [Microsoft Azure Speech](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-speech-to-text-short), and [Phonoryx](https://github.com/zhihz/Phonoryx).

### Local pretrained word practice

[Pronunciada 1.1.4](https://github.com/moglearn/pronunciada) adds an optional
local CPU fallback for English practice of **cap**, **map**, **bag**, and **cat**.
The existing sound checker runs first. The fallback can confirm a clear word
or flag a strong vowel contrast such as *cup* when the prompt is *cap*. It
withholds a result when the audio or phoneme evidence is unclear. Only the
required read-aloud submission can produce mission completion evidence.

Install `pronunciada==1.1.4` into the inference environment and set `PRONUNCIADA_CACHE` to a private
local model directory. With the variable set, run
`python -c "from pronunciada import Scorer; Scorer('en', precision='int8', prosody=False)"`
once while online to populate the checkpoint. The inference service checks for
the cached model before loading it. Check `pronunciada_practice_ready` on the
local inference health endpoint.

For comparison, the private benchmark accepts `--pronunciada` and
`--openpronounce-model` alongside the current ZIPA or Phonoryx options. The
benchmark uses Pronunciada's published coaching flags, which is a different
policy from the learner-facing four-word practice. OpenPronounce runs from a
local checkpoint with transcription and synthetic reference creation disabled.

## Student translation checker

Open **Tagasalin → Magsanay magsalin** for ten English-to-Filipino exercises
per day from the learner's grade. The browser checks the answer locally and
saves progress. The learner can listen, revise their answer, or compare it
with an example.

Every prompt has approved Filipino alternatives. The checker also recognizes
common spelling variants and specific changes in word order that preserve
meaning. The six original exercises and “I see a red bag.” use multinomial
logistic regression trained on 184 authored examples of complete, incomplete,
and meaning-changing translations. Model features include single words and
sequences of two or three words. For the red-bag exercise, a trained prediction
can flag a changed or missing detail. A correct verdict requires a match to an
approved answer or an equivalent form of that answer. Other phrasings can
receive an uncertain result. Classroom accuracy needs separate evaluation
with independently reviewed pupil responses.

Reproduce the browser weights with Python and scikit-learn 1.9:

    python ml/scripts/train_translation_checker.py

The training labels are in `ml/data/translation-checker-pilot.json`. The daily
prompts and approved translations are in
`apps/linguakids_web/src/translation-practice-bank.json`. Vite bundles the
resulting `translation-checker-model.json`. The training uses original
development examples.

## Photo vocabulary

Open **Translator** as an educator or while learning in the student workspace.
**Open camera** shows an adjustable frame. Tap the preview or use the arrow
keys to move it. Choose **Small frame** or **Large frame**, then select
**Scan selected area**. The app takes pixels from that area and looks for the
main object. **Choose photo** accepts JPG, PNG, and WebP up to 12 MB.
EfficientDet-Lite2 and COCO-SSD detect common objects in the
browser. The translator gives priority to labels on which the two models agree
and favors a detected thing over people in the background. Choose another
label or switch between English and Tagalog.

The bilingual card shows the object names, category, definitions, examples,
and a suggested practice task for the learner's grade. Listen buttons use the
app's existing audio settings. Each card marks the name as a suggested match.
An independent label needs a higher score and must pass the checks for
conflicting labels on the same image region. If no reliable result remains,
the app prompts for a clearer picture and keeps typed text.

Bottle, book, and cell-phone detections receive a second check. The detector
passes the object crop to MobileNet V1 with a logistic regression classifier
trained on Open Images bottle, book, and phone crops and similar objects such
as boxes, tablets, and remote controls. The classifier can correct the label.
It withholds the label when the score is low or a rotated crop gives it
evidence for a different object.

The verifier was fitted to 274 crops from 271 public images, plus rotated
copies, and evaluated on 124 distinct crops from the separate Open Images test
split. It returned 77 object cards and 72 were correct. It returned the
correct bottle card for 31 of 32 bottle crops. These results describe the
verifier on this targeted set of cropped objects. The two reported screenshots
were used for local regression checks.
In a smaller end-to-end browser check with 30 labeled crops, the app returned
14 correct first labels, 9 incorrect first labels, and 7 retake prompts. The
same crops with only the original detector returned 15 correct first labels,
9 incorrect first labels, and 6 retake prompts. The two screenshot crops
produced retake prompts with the verifier. The separate verifier results
above measure crops whose location is already known.
See the [Open Images dataset](https://storage.googleapis.com/openimages/web/download_v7.html)
and `public/model-credits.txt` for attribution.

### Whole-scanner evaluation

The scanner was evaluated across the 80 categories of COCO 2017 validation,
including animals, food, home items, school supplies, and technology. The
benchmark selects unique photos with at least one visible target object.
The first 160 images were used to compare configurations. A separate set of
159 images across all 80 categories was then evaluated in Edge using both
production bundles. Both detectors use pretrained weights.

| Measure on the 159 separate photos | Previous build | Updated build |
| --- | ---: | ---: |
| Cards matching an annotated label and region | 224 / 242 (92.6%) | 216 / 228 (94.7%) |
| Cards covering the region of an annotated object with a different label | 4 | 0 |
| Cards without a sufficiently overlapping annotation | 14 | 12 |
| Selected target objects found | 64 / 159 | 64 / 159 |
| Photos that prompted a retake | 16 | 20 |

The benchmark requires at least 50% intersection-over-union to confirm an
annotated match. Results describe this COCO sample. A photo may contain
additional objects that COCO does not annotate, and the scanner can still
miss an object or suggest the wrong label on a new photo. One of the two
original bottle examples showed a bottle card and the other prompted a
retake. Those photos were used for local regression checks and excluded
from the dataset.

To download the two COCO subsets and evaluate the current build, run from
the repository root with Python, Node, and Microsoft Edge installed:

```powershell
$objectDataset = Join-Path $env:TEMP 'lk-broad-photo'
python -m pip install Pillow
python ml/scripts/prepare_object_scanner_benchmark.py $objectDataset
python ml/scripts/prepare_object_scanner_benchmark.py $objectDataset --reserve
npm --prefix apps/linguakids_web run build
$browserTools = Join-Path $env:TEMP 'lk-browser-eval'
npm install --prefix $browserTools playwright
$env:PLAYWRIGHT_MODULE = Join-Path $browserTools 'node_modules/playwright'
node ml/scripts/evaluate_object_scanner.cjs $objectDataset reserve.json apps/linguakids_web/dist
```

Pass another built `dist` folder as an additional argument to compare it on
the same images. See the [COCO dataset](https://cocodataset.org/#download) and
the [EfficientDet-Lite2 model](https://developers.google.com/edge/mediapipe/solutions/vision/object_detector#efficientdet-lite2-model).

### Extended object vocabulary

The broad classifier uses MobileNet image features with a logistic regression
head trained for 39 categories, including a mixed group of unrelated objects.
It checks accessory and container detections and can identify additional
objects from a selected camera area. A new label must agree across the
original crop and its mirror image. The scanner requires a higher score
for suggestions that it makes from the entire selected area.

The baseline training set had 1,522 unique photos (1,136 Open Images and 386 LVIS).
The separate test set has 722 photos. The classifier returned 312 labels for
those test crops and 293 matched the annotations. The sources include
school supplies, containers, food, accessories, animals, and electronics.
The LVIS selection excludes photos from the two COCO browser benchmark
subsets. [Open Images](https://storage.googleapis.com/openimages/web/download_v7.html)
and [LVIS](https://www.lvisdataset.org/) provide the annotations.

| Measure on 127 held-out photos using the selected area | Previous build | Updated build |
| --- | ---: | ---: |
| Correct first label | 38 | 55 |
| Wrong first label | 30 | 17 |
| Retake prompt | 59 | 55 |
| Non-shoe object labeled as a shoe | 7 | 0 |

On the separate 159-photo COCO regression set the updates preserved the
216 confirmed matches out of 228 displayed suggestions. The reported jar
photo now prompts a retake. A correctly labeled jar photo produces the
English and Filipino vocabulary card. Each scan also clears the previous
photo's word from the translation form.

To reproduce the broad classifier and browser comparison with Pillow, NumPy,
and scikit-learn, prepare the COCO manifests above and run:

```powershell
$wideData = Join-Path $env:TEMP 'lk-wide-photo'
New-Item -ItemType Directory -Force $wideData | Out-Null
curl.exe -fL 'https://dl.fbaipublicfiles.com/LVIS/lvis_v1_val.json.zip' -o "$wideData/lvis_v1_val.json.zip"
Expand-Archive "$wideData/lvis_v1_val.json.zip" -DestinationPath $wideData -Force
python ml/scripts/prepare_wide_photo_data.py $wideData --lvis "$wideData/lvis_v1_val.json" --exclude-coco "$objectDataset/manifest.json" "$objectDataset/reserve.json" --browser-samples
node ml/scripts/photo_vocabulary_embeddings.cjs $wideData --wide
python ml/scripts/train_photo_vocabulary.py $wideData --wide --output apps/linguakids_web/src/wide-object-verifier-model.json
npm --prefix apps/linguakids_web run build
node ml/scripts/evaluate_object_scanner.cjs --focused "$wideData/browser" manifest.json apps/linguakids_web/dist
```

### Bottle, book, and phone verifier setup

To rebuild the verifier dataset and fit the head from the repository root
with Pillow, NumPy, and scikit-learn installed:

```powershell
$photoDataset = Join-Path $env:TEMP 'lk-photo-open-images'
python ml/scripts/prepare_photo_vocabulary_data.py $photoDataset
node ml/scripts/photo_vocabulary_embeddings.cjs $photoDataset
python ml/scripts/train_photo_vocabulary.py $photoDataset
```

The COCO labels and the additional object labels have authored vocabulary in `src/photo-vocabulary.json`
under the web app. Photos and cards stay in the browser view. The detector
loads the packaged model from the same app origin on first use, including in
the local laptop collection. The feature needs no API key or new account.
Google's Gemini Developer API terms exclude apps directed at people under 18.
See [Google's Age Requirements](https://ai.google.dev/gemini-api/terms#age-requirements).

From the repository root in PowerShell:

```powershell
Set-Location apps/linguakids_web
npm.cmd ci
npm.cmd test -- src/tools.test.jsx --maxWorkers=1
npm.cmd run build
```

Reload the existing local collection URL once the build completes. On a
deployed site, serve the web app over HTTPS to enable the browser camera.

### Adding Open Images V7 examples with FiftyOne

[FiftyOne](https://github.com/voxel51/fiftyone) downloads a selected set of public images for the scanner development workflow. The annotations and image splits come from [Open Images V7](https://storage.googleapis.com/openimages/web/download_v7.html). A bounding box gives the position and size of a labeled object in the original photo.

The importer uses the existing vocabulary taxonomy and selects bounding boxes for supported objects and the broad “other” group. It excludes image IDs from earlier manifests before sampling. LinguaKids uses the additions from the upstream `validation` split to fit the verifier and reserves additions from the upstream `test` split for evaluation. FiftyOne fetches the selected images by ID. The importer writes RGB crops and a manifest with provenance for the existing MobileNet embedding and logistic regression tools. The browser uses the exported verifier weights. The public photos and the FiftyOne package stay in the development environment.

To extend a previous wide dataset from the repository root, first set `$base` to the workspace that contains its `samples.json` and `embeddings.json`. These files are generated by the existing wide data preparation and embedding scripts.

```powershell
$base = 'C:\path\to\prepared-wide-photo-data'
$subset = Join-Path $env:TEMP 'linguakids-open-images-v7-extension'
$toolsDir = Join-Path $env:TEMP 'linguakids-fiftyone-env'
python -m venv $toolsDir
$datasetPython = Join-Path $toolsDir 'Scripts/python.exe'
& $datasetPython -m pip install 'fiftyone==1.22.1'
& $datasetPython -m ml.scripts.prepare_fiftyone_photo_data $subset --exclude-manifest (Join-Path $base 'samples.json') --browser-samples
node ml/scripts/photo_vocabulary_embeddings.cjs $subset --wide
& $datasetPython -m ml.scripts.train_photo_vocabulary $base --extra $subset --wide --output (Join-Path $subset 'candidate-verifier.json')
```

The optional `--metadata $base` flag reuses the raw class and bounding-box CSV files from a previous wide data preparation run. Use additional `--exclude-manifest` flags for other datasets already used by the verifier. The optional `--browser-samples` flag exports selected held-out crops for the existing browser benchmark. Compare the candidate and current verifier on the same held-out crops and evaluate the browser workflow before activating candidate weights. The [FiftyOne Open Images V7 documentation](https://docs.voxel51.com/dataset_zoo/datasets/open_images_v7.html) describes class and split selection.

#### Local evaluation of the FiftyOne extension

The extension contributed 265 fitting photos from 28 vocabulary groups and
246 held-out photos from 34 groups. Its 511 image IDs are disjoint from the
previous manifests used for this run. The updated verifier combines the
265 fitting photos with the 1,522 baseline photos. The local dataset and its
manifest are under `ml/data/raw/open-images-v7-fiftyone`.

| Evaluation and sample | Previous correct / wrong / retake | Updated correct / wrong / retake |
| --- | ---: | ---: |
| Browser on 112 focused crops from the new Open Images test split | 43 / 20 / 49 | 47 / 19 / 46 |
| Browser on the previous 127 focused crops | 55 / 17 / 55 | 56 / 16 / 55 |
| Verifier alone on all 246 new held-out crops | 108 / 10 / 128 | 118 / 9 / 119 |
| Verifier alone on the previous 722 held-out crops | 293 / 19 / 410 | 297 / 20 / 405 |

On the separate 159-photo COCO regression set, both browser builds reported
216 confirmed suggestions out of 228 and found 64 of 159 selected targets.
The two focused browser tests use cropped photos and record the first label.
The verifier-only rows evaluate preselected crops and have different
denominators. The updated weights are in `wide-object-verifier-model.json`.

### Activities of Daily Living object sample

Shahria and Rahman's [Activities of Daily Living Object Dataset](https://doi.org/10.6084/m9.figshare.27263424)
contains bounding boxes for everyday items, including writing supplies and
household objects. The authors identify the release as CC BY 4.0 in the
[dataset paper](https://www.mdpi.com/1424-8220/24/23/7566). The LinguaKids
sample was retrieved from Figshare file 49886028 using selected ZIP members.

The local sample at `ml/data/raw/adl-object-vocabulary` contains 144 object
crops across 20 vocabulary groups. The 81 fitting crops come from the
author's Train directory and the 63 benchmark crops come from Valid.
The manifest records the archive member, source label, normalized object
box, upstream partition and image SHA-256 for each crop. Two candidate
crops were excluded in the exact and near-duplicate checks against the
existing photo data and the selected sample. The ADL archive assigns new
image names to examples drawn from multiple upstream datasets. Residual
cross-dataset overlap is possible.

The work uses the existing crop, embedding and training formats. To compare
a build on the included browser cases, use the same Playwright setup as the
scanner benchmark above.

```powershell
$adl = 'ml/data/raw/adl-object-vocabulary'
node ml/scripts/evaluate_object_scanner.cjs --focused (Join-Path $adl 'browser') manifest.json apps/linguakids_web/dist
```

The candidate verifier was fitted on 1,868 photos, including the 81 ADL
fitting items. The browser test evaluates the first label on the selected
area. On the 63 ADL crops, the candidate returned 28 correct first labels,
6 wrong first labels and 29 retake prompts. The previous build returned
27 correct first labels, 6 wrong first labels and 30 retake prompts on the
same images. Both builds produced 47 correct, 19 wrong and 46 retakes on
the 112 Open Images focused cases, and 56 correct, 16 wrong and 55 retakes
on the older 127 focused cases.

On the separate 159-photo COCO regression set, the verifier update preserved 216 confirmed suggestions out of 228 and 64 of 159 selected targets. The local web build loads the updated verifier weights.

### Focused camera and expanded DINOv2 vocabulary

The browser runs the quantized Hugging Face DINOv2 ViT-S/14 encoder locally.
The updated classifier head was fitted on 2,620 labeled crops drawn from Open
Images, COCO and LVIS. The additional 546 crops are listed with a source image
ID, bounding box and separate training or test split in
`ml/data/object_recognition_open_images_v7.json`.

Comparing classifier heads on the same 141 added Open Images test crops:

| Classifier head | Correct | Wrong | Retake |
| --- | ---: | ---: | ---: |
| Previous | 43 | 18 | 80 |
| Expanded | 98 | 0 | 43 |

The flower subset improved from 2 to 12 correct out of 24. These are results on
labeled crops. Performance varies on full scenes and live cameras. The
scanner uses the tapped region, checks agreement between overlapping views
when using the DINOv2 classifier, and asks for another image when no match is
reliable. Finger taps can also request camera focus on devices that expose this
capability. The photo stays in the browser. Optional public-reference comparison
loads public thumbnails and compares them locally.

### Everyday objects and printed references

LinguaKids uses the same DINOv2 encoder with a second logistic regression
classifier for 26 everyday object categories. The dataset combines LVIS and COCO
box crops, Open Images V7 examples, and selected Wikimedia Commons photos of
items such as walis tambo, dustpans, notebooks, glasses, and ink bottles. The
1,287 training photos and the 542 evaluation photos have distinct source IDs.
Source URLs, split, and Commons attribution are recorded in
`ml/data/everyday_photo_samples.json`. Raw source photos remain outside the app.

Both classifiers were evaluated on the same 542 labeled crops. Correct and
retake counts refer to target objects. Wrong suggestions include false matches
on out-of-scope objects.

| Classifier | Correct | Wrong suggestions | Target objects withheld | Out-of-scope photos withheld |
| --- | ---: | ---: | ---: | ---: |
| Previous DINOv2 vocabulary | 28 | 45 | 204 | 265 |
| Everyday vocabulary head | 141 | 12 | 121 | 268 |

On the new head, walis tambo was correct on 3 of 3, dustpan on 2 of 3, ink
bottle on 2 of 4, and calculator on 9 of 12. Notebook was correct on 1 of 8,
drinking glass on 4 of 11, and map on 1 of 4. These small samples are
cropped-photo checks. Live capture performance depends on framing, lighting,
and what is in the background.

Use the preparation and fitting commands below with the LVIS v1 validation
archive, Open Images validation/test box CSVs and class descriptions, and the
existing RGB-crop manifests. Training also requires NumPy, Pillow, scikit-learn,
and ONNX Runtime.

```powershell
python -m ml.scripts.prepare_everyday_photo_data $dataset --lvis $lvisArchive --open-images $annotationDirectory --prior $wideSamples --prior $expansionSamples --prior $cocoSamples
python -m ml.scripts.train_everyday_vocabulary $dataset --output apps/linguakids_web/src/everyday-object-model.json
```

In **Camera & photos → Labels & references**, OCR reads the printed brand,
book title, poster title, or caption. The pupil can check and edit the text
before looking it up. The AlcoPlus and Green Cross entries display a specific
alcohol type when the corresponding wording is readable. The periodic table
lookup supports all 118 element names, symbols, and atomic numbers. The people
lookup uses captions or typed names and includes an offline bilingual starter
catalog plus the existing text-only Wikidata lookup for other names.
