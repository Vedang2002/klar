# [**Klar**](https://klar-5btz.onrender.com): the site visit copilot

**Photos and the conversation from a home visit go in. The installer's checklist comes out, every answer with its
proof, and anything missing or contradictory flagged before the consultant leaves the house.**

A solar / heat-pump consultant spends an hour at a house, talks with the owners and takes photos. Afterwards someone
turns that into the installer's checklist. Anything missed (a closed fuse cover, an old meter cabinet, a fibre-cement
shed roof) means a second visit or a surprise on installation day.

Built for the Reonic track of the CSEE × OpenAI Hackathon, Munich, December 2026.

# [**Pitch Deck**](https://preranaprakashnaik-alt.github.io/klar-pitch-deck/#slide-1)

## What it does

- **Fills Reonic's checklist** (any checklist in Reonic's block format; nothing about one checklist is in the code)
  from a transcript in Reonic's JSON, voice notes, typed notes or a pasted homeowner email, plus unsorted photos.
- **Every answer has its proof:** the quote with its time, or the photo. Status per field: filled, missing,
  conflict (sources disagree) or needs a person. Signatures stay empty.
- **Photos sort themselves** into the checklist's upload slots; blurry, dark or glary photos are named so they can
  be retaken on site.
- **Flags an installer would raise:** possible asbestos, an old meter cabinet, a main fuse behind a closed cover,
  a photo that contradicts what was said.
- **On the phone, during the visit:** capture photos and voice notes, see what is still missing, correct a field by
  voice ("no, it's the heat pump tariff"), undo.
- **Hand over:** export in the brief's JSON shape, and a drafted message asking the homeowner for what is still open.

## What the brief asks for, and where it is

| Goal in the brief | In Klar |
|---|---|
| Fill the example checklist from photos and a transcript: choices, free text, photos in the right slots | Step 02 "Fill". The pipeline is `app/pipeline.py`; the result is shown in step 03 "Review" |
| Show the evidence for every answer | Tap any answer in Review: the photo, or the quote with speaker and time, and what it replaced |
| Flag gaps and conflicts (missing photos, missing information, photo against conversation, things easy to overlook) | The decision queue in Review, the photo list in step 01 "Capture", and the flags in step 04 "Hand over" |
| Let the user refine: correct a field or add a photo, and the checklist updates | Change any answer by tap, by typing or by voice; add or remove photos, notes, messages; only what changed is read again. An answer given by a person is never overwritten |
| Stretch: photo quality check | Each photo is checked for blur, darkness, glare and fingers (measured in code and judged by the model); the checklist's own quality item is filled from that |
| Stretch: voice notes on site | The microphone in the app: record, read what was understood, send or discard, undo |
| Stretch: more sources | Paste a homeowner's email or message; it is read like the conversation and cited as evidence |
| Stretch: ask for what is missing | Hand over drafts a message to the homeowner listing the open photos and questions; it opens in a mail app or web mail, and the reply can be pasted back |
| Stretch: any checklist | Nothing about one checklist is in the code. `checklists/wallbox.example.json` is a second checklist with show/hide conditions; pick it or upload your own when starting a visit |

## Setup

You need Python 3.12 or newer (the pinned packages do not install on 3.11; the Docker image uses 3.12) and an OpenAI API key. There is
no build step and no database server.

Windows:

```
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
python -m uvicorn app.main:app
```

macOS / Linux:

```
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m uvicorn app.main:app
```

Put `OPENAI_API_KEY` into `.env` before starting. Then open http://localhost:8000 (the story of a visit) or
http://localhost:8000/app (the app). `http://localhost:8000/static/phone.html` shows the app in a phone frame for a
projector.

| Variable in `.env` | Needed | What it does |
|---|---|---|
| `OPENAI_API_KEY` | yes | all model calls and speech-to-text |
| `MODEL`, `MODEL_FAST` | no | default `gpt-6.1-terra` and `gpt-6-luna`; one step can be overridden with `MODEL_VISION`, `MODEL_READ`, `MODEL_AUDIT`, `MODEL_JUDGE`, `MODEL_VOICE` |
| `STT_MODEL` | no | speech-to-text, default `gpt-4o-mini-transcribe` |
| `HOURLY_USD_CAP`, `DAILY_USD_CAP` | no | model calls stop once the last 60 minutes cost $10 or the day costs $100 (defaults), across the server and the test scripts. Costs are computed from OpenAI's list prices in `app/config.py` |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | no | switches tracing on (see "How it works") |
| `DB_PATH`, `VISITS_DIR` | no | where visits are stored: default `app.db` (SQLite) and `var/visits/` (photos) in the repo folder |
| `BRIEF_DATA_DIR` | no | where the test scripts look for the organisers' files, default `brief/` |

**Try a complete visit without any organiser data.** Four of our test visits are complete in this repo (photos,
conversation, expected answers):

```
python scripts/evaluate.py aydin
```

This runs the Aydin visit through the real pipeline (about 30 seconds and $0.13), scores it against
`tests/visits/aydin/expected.json`, and leaves it in the app as "Test · Aydin · …" and on the page "How we know it
works". The same works for `petersen`, `novak` and `schmitz`. Or do it by hand: start a visit in the app, add the
photos from `tests/visits/aydin/photos/` and `tests/visits/aydin/transcript.json`, and press "Fill the checklist".

**Organiser data.** Reonic's example photos and transcripts are not in this repo. To run the test visits that use
them (`becker`, `hoffmann`, `garage`, `conflict`, `followup`, `wallbox`), unpack the organisers' archive under
`brief/`; the files are found by name. `scripts/lab_run.py` reads its own sets from `data/` (see "How we know it
works").

**On a phone over Wi-Fi.** Start with `--host 0.0.0.0` and open `http://<this computer's address>:8000/app`. Taking
photos and typing work over plain http. Browsers only allow the microphone on https, so for voice create a
certificate and start a second address:

```
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -keyout key.pem -out cert.pem -subj "/CN=<address>" -addext "subjectAltName=IP:<address>"
python -m uvicorn app.main:app --host 0.0.0.0 --port 8443 --ssl-keyfile key.pem --ssl-certfile cert.pem
```

The phone warns once about the self-made certificate.

**Docker.** `docker build -t klar .` and `docker run -p 8000:8000 --env-file .env klar`. Visits live inside the
container unless `DB_PATH` and `VISITS_DIR` point at a mounted folder.

**Demo data.** Set `SEED_DEMO=true` to load four finished test visits and their scores when the visit database is
empty. Refresh the snapshot with `python scripts/demo_snapshot.py export`.

**Tests without a key.** `python scripts/smoke.py` and `python scripts/test_pipeline.py` run the whole pipeline
against a scripted model.

## How it works

Separate steps, not one prompt. Models read and judge; Python checks quotes, counts, ranks and decides statuses.
Photos and conversation run in parallel. A new photo or note re-runs only what it changes.

| Step | Who | What |
|---|---|---|
| Read each photo | vision model (`MODEL_VISION`) + Pillow | what it shows, readable text ("3 x 35 A"), what is hidden, risks, quality issues; sharpness and brightness are measured in code |
| Sort photos | code | slot per photo from the reader's proposals; duplicates found by image hash |
| Who is speaking | fast model | consultant / homeowner / a played video |
| Read the conversation | `MODEL_READ`, one call per checklist section | answer, basis (measured, corrected, stated, estimated…), quotes, what it replaced |
| Verify | code + audit model | every quote must exist in the cited line; a sceptical second model drops answers the evidence does not support |
| Cross-check | code + judge model | photo vs. conversation: agreement raises confidence, a contradiction becomes a **conflict** with both sides, never silently settled |
| Photo quality | code | the checklist's own quality items, ticked or not from each photo's issues |
| Flags | judge model, then code | risks for the planner, grounded in this visit; retake list for unusable or glary photos |

Every step is logged to the visit's trace (shown in the app) and to **Langfuse**: one trace per visit run, a span per
step, each model call nested under its step with tokens, cost and latency (`app/llm.py`).

**Rules the code keeps, whatever a model says**
- An option must exist in the checklist; a quote must be found in the line it cites; an answer without evidence
  is not filled.
- Statuses are the brief's: filled, missing, conflict, needs a person. Signature fields are never filled.
- An answer given or corrected by a person is marked as theirs and is never overwritten by a later run.
- Every step is idempotent: a second run reads only photos and sources that are new, so adding one photo costs
  one photo.
- Nothing about a particular checklist is in the code. `app/checklist.py` compiles any checklist in Reonic's block
  format (including show/hide conditions) into fields and photo slots.

**Where things are kept.** One JSON document per visit in SQLite (`app.db`), photos as files under `var/visits/`.
Domain knowledge (meter cabinets, asbestos, main fuse, …) is text in `app/knowledge/domain.md`, prompts are one
file per step in `app/prompts/`.

## How we know it works

There is no real data with known answers, so we made our own and score every field in code
(`lab/score.py`): correct, wrong, missed, **invented** (filled something the visit does not settle), overconfident.

- **20 generated complete visits** (`data/lab/synth/`): a model first invents a house and its true checklist, plants
  5 traps from a catalogue, then writes a 30-minute conversation and generates 8 photos from that truth.
  Visits 13–20 were made after the prompts were last tuned on 1–12.
- **Reonic's 3 transcripts** with answer keys we wrote line by line (55 fields each).

`python scripts/lab_run.py synth` / `reonic`. Results land in `data/lab/results/` and on the app's
"How we know it works" page.

| Test set | Fields right | Invented answers | Traps caught | Time · cost per visit |
|---|---|---|---|---|
| 20 generated visits (conversation + 8 photos each) | 98.3 % | 4 | 100/100 | 24 s · $0.09 |
| of which held out (8 visits, never tuned on) | 98.1 % | 2 | | |
| Reonic's 3 transcripts (no photos) | 97.4 % | 2 | | 21 s · $0.04 |

Planted traps, caught per kind: asbestos in an old roof 9/9, a photo too blurry or glary to read 7/7, a guess, measured later 7/7, main fuse behind a closed cover 8/8, the homeowner corrects themselves 9/9, a change of mind at the end 4/4, two numbers that look alike 9/9, something nobody mentioned 10/10, an outdated meter cabinet 10/10, talk about a different house 10/10, a photo that contradicts the talk 9/9, a suggestion, not a fact 8/8.
Every trap matches strictly on its field or flag (after aligning the 10 undecided `old_meter_cabinet` keys in the local test set to `needs_human`).
Measured 2026-12-12 22:40 with MODEL_VISION=gpt-6.1-terra, MODEL_READ=gpt-6.1-terra, MODEL_AUDIT=gpt-6.1-terra, MODEL_JUDGE=gpt-6.1-terra, MODEL_FAST=gpt-6-luna (`TEMPERATURE=0`).

What changed the numbers tonight, measured on the same visits:
- **Reading model:** the fast model (`gpt-6-luna`) read the conversation at 91 % on Reonic's transcripts (two runs:
  93.1 %, 88.9 %); `gpt-6.1-terra` at ~95 % (94.9 %, 95.7 %) for about 2 cents more per transcript. `gpt-6.2-sol`
  was no better (95.7 %) at five times the price. Terra is now the default.
- **Photo resolution:** the reader now gets photos at 1536 px instead of 1024. At 1024 it could read the label
  "3 x 35 A" but not the "35A" on each fuse, so it would not confirm the main fuse; at 1536 it reads both, and the
  meter reading too.
- **Retake flag & keeping unreadable detail shots:** a close-up meant for a detail slot that is unreadable (glare,
  blur) stays in its slot marked `usable: false` ("retake"), instead of looking missing; usable glary/blurry photos
  are named in "Retake before you leave" (glare trap 2/7 → 7/7; photo-quality item errors 16 → 3 across 20 visits).
- **Explicit "No" vs. unmentioned:** when the conversation settles that an item does not apply (only a wish, a
  neighbour's system, turned down, plainly denied), it answers "No"; unmentioned items still stay open.
- **Deterministic extraction (`TEMPERATURE=0`, `SEED=7`):** reduced run-to-run drift on transcripts (Reonic transcripts
  94.0 % → 97.4 %, transcript 1 reaching 100 %).
- **Bidirectional photo-vs-speech contradictions:** when a photo fills a field and the speaker says something that fits
  no choice option (e.g., "small heater under the sink" vs. a tank photo), it still raises a `conflict`.
- **A rule we tried and removed:** "a choice for one system answers only that system's part" removed 3 invented
  § 14a answers, but left the field open in 13 visits whose key expects it in both parts. The generated keys
  disagree with each other here, so the rule was tuning to key noise. We kept it out.

Run-to-run noise is still possible when `TEMPERATURE` is changed or on edge phrasing: quote averages over several runs
when comparing prompts.

### Ten scenario visits (`tests/visits/`)

The generated visits above all have the same shape. These ten each test one situation, with the expected answers
written down first (`expected.json`): answers per field, the slot each photo belongs in, flags that must be raised,
flags that must not be raised, fields that must stay empty. `python scripts/evaluate.py` runs them and the app
shows the result, misses included.

| Visit | What goes in | What it tests | Checks passed |
|---|---|---|---|
| aydin | conversation + 10 photos (ours) | the photos contradict the homeowner; asbestos carport; not the owner | 40 / 41 |
| petersen | conversation + 11 photos (ours) | existing PV, two meters, talk that is not about this house | 43 / 43 |
| novak | 5 voice notes + an email + 8 photos (ours) | no conversation at all; self-corrections; a useless photo | 31 / 32 |
| schmitz | conversation + 8 photos (ours) | dark and unreadable photos; much must stay open | 37 / 37 |
| becker | Reonic transcript 1 + 12 Reonic photos | the full case: answers that change during the visit | 48 / 48 |
| hoffmann | Reonic transcript 3, no photos | conversation only: every photo slot must come out missing | 27 / 27 |
| garage | 5 Reonic photos + a voice note | asbestos roof and old meter cabinet from photos | 18 / 18 |
| conflict | 2 Reonic photos + a homeowner message | the photo shows a tank, the homeowner says there is none | 11 / 11 |
| followup | a voice note + an email | an email fills what the visit left open | 16 / 16 |
| wallbox | 2 Reonic photos + a voice note | a different checklist with conditions | 21 / 21 |

**292 of 294 checks (0 invented)**, 15 to 26 seconds and $0.01 to $0.11 per visit ($0.54 for all ten). Measured
2026-12-12 22:35 with the default models (`gpt-6.1-terra` for every step, `gpt-6-luna` for the small ones).

The two misses:
- **aydin:** the photo of the carport was placed as a possible outdoor-unit location and a scaffolding area instead
  of "roof surfaces not to cover". The asbestos flag for it is still raised.
- **novak:** the existing balcony module field was left open where we expected the 600 watts from the owner's email.

These visits are not a held-out set: prompts were changed after looking at failures on them. Scores move by one or
two checks between runs.

## Known limitations

- **Old meter cabinet:** flagged in 10/10 visits and suggested as `needs_human` when visible in a photo, so a planner
  or electrician still confirms replacement.
- **Photo angles check:** code cannot tell whether two photos of the same subject show distinct angles, so that
  checkbox option is left for a person to tick (`needs_human` with a note).
- **Photo slots:** a photo with an unusual subject can land in the wrong slot (the carport in "aydin"). A person
  can move it in two taps, but nothing tells them to.
- **Generated test data:** the visits and photos are model-made. They are hard (spoken IDs, corrections, other
  people's houses), but real visits will be messier. The answer keys for Reonic's transcripts were written with a
  model's help and reviewed by us. We have not tested on a real visit.
- **The conversation is not recorded by the app.** It reads a transcript in Reonic's format, voice notes and
  pasted messages. A voice note has one speaker; there is no speaker separation for audio.
- **Voice in the browser** needs https (or localhost).
- **The message to the homeowner is a draft.** The app opens it in a mail app or web mail and copies it; it does
  not send anything itself, and the reply is pasted back by hand.
- **One user, one machine.** No login. Visits are in a local SQLite file and photos on the local disk; runs are
  coordinated inside one server process, so it must run as a single instance.
- **English only.** Prompts, domain knowledge and all tests are in English.
- **Cost and time** are for the models named above at OpenAI's list prices on 11 December 2026; a visit with a
  30-minute conversation and about ten photos took 20 to 35 seconds and cost $0.09 to $0.19.

## Data, images and privacy

- **Organiser data:** Reonic's example photos and transcripts are not in this repo and were used only for this
  hackathon. Their example checklist template (`checklists/reonic_example.en.json`) is included because the app
  needs a checklist to run.
- **Images:** every photo under `tests/visits/*/photos/` was generated by us with Google's Gemini image model from
  the prompts in each visit's `image_prompts.md`. No public or third-party images are used. The people, addresses
  and conversations in our test visits are invented.
- **Where data goes:** photos, transcripts and notes of a visit are sent to OpenAI for reading. With Langfuse keys
  set, the same content (including photos and names) is also stored in the Langfuse project as traces. Without
  Langfuse keys nothing is sent there.
- **Third-party code in the repo:** three.js (MIT), GSAP and Plotly in `app/static/vendor/`, the Geist typeface
  (SIL Open Font License), and the Langfuse agent skill in `.claude/skills/langfuse/` (MIT).

## Repo

```
app/main.py        API + pages            app/pipeline.py   the steps above
app/llm.py         every model call       app/prompts/      one prompt per step; app/knowledge/domain.md
app/static/        the app (index.html, app.js, app.css), phone.html, landing/ (the story page)
checklists/        Reonic's example checklist and a wallbox checklist (any checklist works)
demo/              self-loading test visits, photos, processing logs and scores
lab/, scripts/lab_run.py   scorer and test runner      tests/visits/   scenario visits (scripts/evaluate.py)
docs/              brief, decisions, pitch; docs/KIT.md = the hackathon kit this started from
```

**Pitch Deck:** [**https://preranaprakashnaik-alt.github.io/klar-pitch-deck/#slide-1**](https://preranaprakashnaik-alt.github.io/klar-pitch-deck/#slide-1) (also see `deck/`).
