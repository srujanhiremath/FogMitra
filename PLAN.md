# FogMitra — complete build plan (Winter Hacks, WeMakeDevs x AWS)

> Self-contained: a fresh chat can build from this file alone.
> Step 0 of the build: copy this file into the project folder as `PLAN.md`.

## 1. Context

**Event.** Winter Hacks, Dec 17–20 2026. Submissions close **Sunday Dec 20, midnight IST**. Up to 10 students get a fast-track Amazon interview; 8 teams win AWS credits ($3,000 first, $1,000 x 7). Interviews and prizes are decided separately by judges, organisers and Amazon, so the build must read as strong engineering.

**Builder.** Solo student + Claude Code. AWS account is about two months old (one EC2 instance running, not needed by this project). The user handles GitHub pushes themselves; Claude does not touch GitHub.

**Working directory.** `D:\Users\Srujan N Hiremath\Desktop\Projects Pt. 2\winterHackAmazon` (empty, not yet a git repo).

**Rules that shape the build**
- New work only. Repo history must fall inside Dec 17–20. Commit locally often; the user pushes.
- Submission = public repo + YouTube demo under 3:00 (public or unlisted) + short writeup (problem, build, where AWS fits). AI tools used must be listed (Claude Code).
- The video must show AWS in use. Anything not shown in the video does not count. No live demo.
- Anything not self-made (stock clips, music, map tiles) needs credit and a licence that allows use.
- Student verification on AWS Builder Center is mandatory. Interview eligibility: graduating 2027 or 2028.
- Judging: idea and impact, built on AWS, design and usability, execution ("one feature that runs beats five that almost do"), demo video.

**What past winners had in common (14 projects studied)**
- One named person at one moment, with a one-line thesis.
- Code decides, AI only words it. Several won with no LLM.
- 10–15 AWS services, each with a clear job, all as infrastructure-as-code.
- Real data; anything simulated is labelled. A "Known limits" section, tests, a cost number.
- Live URL + demo video linked at the top of the README.
- Simple frontends are fine; AWS depth is what scored (user's own observation, confirmed by the research).

## 2. The product

**Name:** FogMitra (fog + mitra, "friend").
**Thesis line:** "In fog, the first crash is survivable. The pile-up is what kills. FogMitra tells the cars behind."
**Person and moment:** a family driving home on a north Indian expressway at 6 AM in dense fog, 800 m behind a crash they cannot see.

**What it does**
1. **Crash relay.** The phone's motion sensors detect an impact. Phones approaching on the same carriageway hear "Crash 800 metres ahead, slow down" in Hindi or English within about a second.
2. **Brake-wave relay.** Sudden hard braking, or a sharp speed drop across vehicles ahead, warns drivers behind before they see it.
3. **Stopped-vehicle beacon.** A stationary vehicle on the road (auto-detected or one tap) warns approaching drivers until it moves.
4. **Golden-hour call-out.** After a crash, a 10-second "I'm OK" countdown. If not cancelled, emergency contacts get an SMS with a map link; no acknowledgement in 90 s moves to the next contact. A one-tap `tel:112` button is always shown. FogMitra never auto-dials 112.

**Key design decisions (these are the engineering story)**
- **Warn first, confirm later.** The hazard is relayed to drivers behind immediately as "sudden stop ahead"; a false alarm there costs little. Family is contacted only after the countdown, because a false alarm there costs a lot.
- **Who is "behind"?** Hazards are published to map cells (geohash, about 1.2 km). Each receiving phone decides locally: hazard within 2 km, hazard lies within ±35° of my heading, my heading is within ±35° of the hazard vehicle's heading (excludes the opposite carriageway), and distance is shrinking. Local filtering keeps latency low and location private.
- **Crash vs dropped phone.** Crash = acceleration spike above threshold AND speed above 25 km/h just before AND speed near zero within 6 s. A drop has the spike but not the speed pattern. Thresholds are tuned on real recorded traces (drop, table slam, pothole, hard brake).
- **Hazards expire.** 10-minute TTL unless refreshed by the source or confirmed by a passing driver.
- **Privacy.** Anonymous rotating device IDs; positions kept 60 seconds; no trip history.
- **Fog-aware.** When forecast or observed visibility on the route is low, warning distance is extended and a banner shows the source and its age.

## 3. Architecture

Region: `ap-south-1` (Mumbai). Everything in CDK. TypeScript throughout so the geo logic is shared by phone, backend and tests.

| AWS service | Its one job |
|---|---|
| IoT Core (MQTT over WebSocket) | Real-time link: phones publish telemetry and events, subscribe to hazard topics per map cell |
| IoT Rules | Route telemetry and events to the right Lambda |
| Cognito Identity Pool (unauthenticated) | Short-lived credentials for anonymous phones, scoped to `fogmitra/*` topics |
| Lambda (Node 22, arm64) | `ingest` (telemetry), `hazard` (decide and fan out), `brakewave` (per-cell speed-drop detection), `api`, `channels` |
| DynamoDB (single table, TTL) | Live positions (60 s), active hazards (10 min), contacts, incident ledger; conditional writes so one crash creates one incident |
| Step Functions (task token) | Emergency lifecycle: countdown → SMS contact 1 → wait for acknowledgement → contact 2 → close and log |
| SNS | SMS to verified contacts; ops alarms |
| Polly (Kajal, Hindi + Indian English) | Spoken warnings, pre-generated per distance bucket and cached on the phone for zero delay |
| Amazon Location Service | Map tiles, place search, snapping a hazard to the road |
| EventBridge Scheduler | Fog data refresh every 15 min; hazard expiry sweep |
| SQS (dead-letter queues) | Failed Lambda events are kept, not lost |
| API Gateway HTTP API | Contacts, acknowledgement link, public ledger, latency stats |
| S3 + CloudFront | Web app (PWA) and audio clips over HTTPS (required for phone sensors) |
| Bedrock (Nova Lite) | Words the incident summary sent to contacts from fixed facts; numbers validated; template fallback if unavailable |
| CloudWatch | Dashboard (relay latency p50/p95, active hazards), alarms |

**MQTT topics**
- `fogmitra/telemetry/{deviceId}` — 1 Hz: lat, lon, speed, heading, accuracy, timestamp
- `fogmitra/event/{deviceId}` — CRASH_SUSPECTED, CRASH_CONFIRMED, CANCELLED, HARD_BRAKE, STOPPED, MOVING
- `fogmitra/hazard/{geohash6}` — hazards for that cell; phones subscribe to their cell and the neighbours ahead

**External data (real):** Open-Meteo hourly visibility forecast; airport METAR observations (with report time shown).

## 4. Repo layout

```
PLAN.md
README.md
infra/            CDK app: one stack, cdk.json, tests (assertions)
packages/geo/     shared pure functions: geohash, bearing, "is hazard ahead of me", crash classifier
services/ingest/  services/hazard/  services/brakewave/  services/api/  services/channels/
services/lifecycle/   Step Functions definition + task handlers
web/              React + Vite + TypeScript PWA, MapLibre
  Drive screen    big status, speaks warnings, wake lock, sensor permission
  Try-it screen   two panes (Driver A / Driver B) on a map; press "crash" in A, B speaks
  Live map        active hazards, latency counter
  Recorder        records sensor traces to a file (for tuning and tests)
sim/              replays N virtual vehicles on a real expressway through IoT Core (labelled SIMULATED)
traces/           real recorded sensor traces used by tests
docs/             architecture diagram, writeup, video script, credits
.github/workflows/ci.yml   tests + cdk synth
```

## 5. Build order (solo, about two days)

**Friday Dec 18 — the spine**
1. Copy plan to `PLAN.md`; `git init`; scaffold workspace.
2. User: `aws configure` (Claude never handles keys), confirm region, check Bedrock model access and SNS sandbox (verify own phone number).
3. `packages/geo` with tests (pure functions first).
4. CDK stack v1: IoT policy and Cognito identity pool, DynamoDB, `hazard` Lambda, S3 + CloudFront. Deploy.
5. Web: Drive screen + Try-it screen wired to IoT Core. **Milestone: crash in tab A makes tab B speak.**
6. Commit; user pushes.

**Saturday Dec 19 — depth**
1. Real phone test over the CloudFront URL: sensor permission, wake lock, crash classifier on real traces (user records drop, slam, hard brake).
2. Brake-wave detector and stopped-vehicle beacon.
3. Step Functions emergency lifecycle with SNS and acknowledgement link.
4. Polly clips (Hindi and English), cached offline.
5. Simulator: pile-up scenario on a real expressway stretch.
6. Latency measurement end to end; CloudWatch dashboard.
7. Fog banner (Open-Meteo + METAR). Location Service map.

**Sunday Dec 20 — proof and packaging**
1. Bedrock incident summary with fallback (drop if short on time).
2. Tests green, CI, `cdk synth` clean. Known-limits, real-vs-simulated, cost table, "Where AWS fits" table, AI tools used.
3. Architecture diagram. Writeup.
4. Record video by 6 PM. Upload, check in a signed-out browser.
5. **Submit by 9 PM** (three-hour buffer). Then finish Builder Center profile if not done.

**Cut order if time runs short:** Bedrock summary → fog banner → Location snapping → brake-wave aggregation across devices (keep single-device hard brake). Never cut: crash relay, emergency lifecycle, IaC, README honesty sections, video.

## 6. Things only the user can do

- Student verification, photo and bio on AWS Builder Center (start today).
- AWS CLI credentials on this machine; SNS sandbox phone verification.
- Record real sensor traces with a phone (drop on bed, table slam, hard brake as a passenger).
- Two-device test (phone + laptop, or two phones).
- GitHub pushes (commits dated inside the event window).
- Record and upload the video; fill in the submission form.
- (Dropped) The existing EC2 instance stays running; FogMitra never touches pre-existing infra.

## 7. Demo video (under 3:00)

| Time | Content |
|---|---|
| 0:00–0:20 | Fog pile-up footage (licensed, credited) + thesis line |
| 0:20–0:35 | Who it's for; what FogMitra is in one sentence |
| 0:35–1:30 | Real phones: A "crashes", B speaks the warning; show the latency number; opposite direction stays silent |
| 1:30–1:55 | Hard brake and stopped-vehicle beacon; simulator pile-up on the live map (labelled SIMULATED) |
| 1:55–2:20 | Countdown, SMS arriving on a real phone, escalation in the Step Functions console |
| 2:20–2:45 | AWS: architecture diagram, IoT Core test client showing messages, DynamoDB, CloudWatch dashboard |
| 2:45–2:58 | Honest limits + what's next |

Screen and phone recordings of the working product carry the video; stock footage is only the opening.

## 8. Honest limits (go in the README)

- Helps only where other drivers also run it; says so plainly.
- The web app must stay open on screen; a browser cannot read sensors in the background.
- No real highway crash test; the classifier is tuned on recorded everyday traces and replayed scenarios.
- GPS heading is unreliable below about 10 km/h; last good heading is held.
- SMS is limited to verified numbers while the account is in the SNS sandbox.
- Needs mobile data; fog stretches with no signal get no warning.

## 9. Verification

- `packages/geo` unit tests: same-direction vs opposite carriageway, ahead vs behind, distance buckets, crash vs drop on real traces.
- Infra assertion tests; `cdk synth` in CI.
- End to end on the deployed stack: two devices → crash in A → B speaks within the measured latency; opposite-heading device C stays silent; hazard expires after TTL.
- Emergency path: no cancel → SMS arrives → acknowledge link closes the incident; no acknowledgement → second contact gets the SMS.
- Idempotency: repeated crash events from one device create one incident.
- Simulator run with 20 virtual vehicles: every vehicle behind the crash is warned, none ahead or opposite.
- Live URL and YouTube link open in a signed-out browser. Repo is public and history is within Dec 17–20.

## 10. Submission checklist

- [ ] Public repo, README with live URL and video at the top
- [ ] YouTube video under 3:00, public or unlisted, opens signed out
- [ ] Writeup: problem, build, where AWS fits, AI tools used (Claude Code)
- [ ] Credits and licences for footage, music, map data
- [ ] Builder Center student verification, photo, bio
- [ ] Form submitted before Sunday midnight IST (target 9 PM)

## 11. Changes agreed on Dec 18 (these override the sections above)

1. **Contact alerts: SMS + email.** Indian carriers block SMS from senders not registered on TRAI DLT, and registration takes days. The lifecycle sends an SMS attempt *and* an email through SNS to each contact. The video shows the email arriving; the README states the DLT limit. Test a real SMS as soon as AWS access works.
2. **Demo trigger.** A clearly labelled "Simulate crash" button drives the two-phone demo. A real drop test shows the classifier rejecting a drop.
3. **Hands-free framing.** The Drive screen needs no touch while moving: voice only, big status, wake lock. README calls FogMitra an extra warning, not a safety system.
4. **AWS access.** User signs the CLI in with `aws login --profile fogmitra` (short-lived credentials from the browser session). Claude uses `AWS_PROFILE=fogmitra` and never sees keys.
5. **Hands off existing infra.** Only resources inside the FogMitra CDK stack are created, changed or deleted. The user's running EC2 instance and other existing resources (e.g. the Amplify app `OPED`) are never touched.
6. **Hosting.** CloudFront and Amplify Hosting are blocked on this account until AWS verifies it, so the web app is served from a private S3 bucket through API Gateway + Lambda over HTTPS.
7. **Account plan (Dec 18).** The account stays on the AWS Free plan (user decision: no upgrade). SMS and Transcribe are unavailable on it, so contacts are alerted by **SNS email**; SMS is out of scope. A support case is filed for CloudFront verification, the Amplify app limit and Bedrock ("Operation not allowed"). Until it is resolved: API Gateway + S3 hosting, and a template incident summary (no Bedrock). Swap in CloudFront/Bedrock only if the case is approved in time.
8. **Emergency flow design.** Contacts register their email once (SNS subscription with a per-contact filter policy, confirmed by the contact). After the 10 s countdown the phone sends an `SOS` event over MQTT; the hazard Lambda starts a Step Functions execution named after the incident (one crash = one incident). Each contact is emailed in turn with a short acknowledge link (task token stored in DynamoDB); no acknowledgement in 90 s moves to the next contact. Place name from Amazon Location reverse geocoding.
