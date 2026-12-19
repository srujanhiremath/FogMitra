# FogMitra — complete build plan (Winter Hacks, WeMakeDevs x AWS)

> Self-contained: a fresh chat can build from this file alone.
> Step 0 of the build: copy this file into the project folder as `PLAN.md`.

## 1. Context

**Event.** Winter Hacks, Dec 17–20 2026. Submissions close **Sunday Dec 20, midnight IST**. Up to 10 students get a fast-track Amazon interview; 8 teams win AWS credits ($3,000 first, $1,000 x 7). Interviews and prizes are decided separately by judges, organisers and Amazon, so the build must read as strong engineering.

**Builder.** Solo student + Claude Code. AWS account is about two months old (one EC2 instance running, not needed by this project). The user handles GitHub pushes themselves; Claude does not touch GitHub.

**Working directory.** the repo root (started empty on Dec 18).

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
5. **Hands off existing infra.** Only resources inside the FogMitra CDK stack are created, changed or deleted. The user's running EC2 instance and other existing resources are never touched.
6. **Hosting.** CloudFront and Amplify Hosting are blocked on this account until AWS verifies it, so the web app is served from a private S3 bucket through API Gateway + Lambda over HTTPS.
7. **Account plan (Dec 18).** The account stays on the AWS Free plan (user decision: no upgrade). SMS and Transcribe are unavailable on it, so contacts are alerted by **SNS email**; SMS is out of scope. A support case is filed for CloudFront verification, the Amplify app limit and Bedrock ("Operation not allowed"). Until it is resolved: API Gateway + S3 hosting, and a template incident summary (no Bedrock). Swap in CloudFront/Bedrock only if the case is approved in time.
8. **Emergency flow design.** Contacts register their email once (SNS subscription with a per-contact filter policy, confirmed by the contact). After the 10 s countdown the phone sends an `SOS` event over MQTT; the hazard Lambda starts a Step Functions execution named after the incident (one crash = one incident). Each contact is emailed in turn with a short acknowledge link (task token stored in DynamoDB); no acknowledgement in 90 s moves to the next contact. Place name from Amazon Location reverse geocoding.

## 12. Android app, offline radio relay and signed warnings (agreed Dec 18, evening)

These override earlier sections where they conflict (notably: SMS is back in scope, sent from the phone's own SIM).

### 12.1 Why an Android app
- Browsers grant motion sensors inconsistently (Chrome blocks them silently when its setting is off) and stop all sensors when the screen locks.
- Browsers cannot broadcast over Bluetooth or Wi-Fi, and cannot send SMS.
- The app wraps the same web code with Capacitor; native plugins add what browsers can't. The AWS backend is unchanged: the app talks to AWS directly (IoT Core, Cognito, API Gateway).
- The web app stays for: the judges' Try-it demo, the APK download page, the acknowledge page in alerts, and iPhone users (warnings while the screen is on).
- Distribution: APK download from the website (QR code). The Play Store comes later; Google requires a review for apps that send SMS.

### 12.2 Warning rules (no false alarms)
- Cars behind are warned **only on a confirmed crash**: an impact spike AND moving above 25 km/h just before AND near-stationary within 6 s. A spike alone (dropped phone, pothole) never leaves the phone.
- Cars behind are warned at confirmation, **not after the 10 s countdown**: even if the driver is OK, their car is stopped in fog, and 10 s at 80 km/h is 220 m.
- The countdown decides whether **family** is contacted.

### 12.3 Emergency contacts by SMS from the driver's own SIM
- Countdown ends → the phone immediately texts contact 1: name, time, map link, acknowledge link. It also sends the SOS to AWS.
- Step Functions still runs the escalation: no acknowledgement in 90 s → AWS sends the phone a "text contact N" command over IoT Core → the phone sends it. Email continues in parallel as a backup.
- Phone offline → it texts all contacts at once (SMS needs only basic signal, no data).
- Person-to-person SMS from the user's SIM: no DLT registration, no AWS SMS (unavailable on the Free plan).
- **FogMitra never calls or texts 112 by itself.** Android only lets the phone maker's own software call emergency numbers, and test calls would tie up real emergency lines. A large one-tap 112 button is always on screen.

### 12.4 Offline relay: phone to phone by radio
"AWS when there's signal; phone-to-phone radio when there isn't."
1. **Bluetooth LE broadcast**: connectionless, ~0.1 s, no pairing, ~50–150 m. Carries a compact hazard (type, position, heading, age, hop count, key id). It is the instant first alert.
2. **Google Nearby Connections** (Bluetooth + Wi-Fi): links nearby phones to pass the **full signed warning** and relay it further.
3. **Wi-Fi Aware** where the phone supports it: connectionless publish/subscribe with a larger payload and longer range. Use it if available; otherwise skip.
4. **Relay**: a phone that accepts a warning re-broadcasts it, up to 3 hops, so it ripples back through the queue (~150 m per hop). Duplicates are dropped by hazard id.
5. Receivers run the same "is it behind me?" check as the AWS path.
6. **Store and forward**: any phone in the chain uploads radio-heard warnings to AWS when it gets signal; AWS then spreads them over 2 km.

### 12.5 Signed warnings (anti-fraud)
- **AWS root key**: an asymmetric key in AWS KMS (ECC P-256). Its public key is built into the app.
- **Device key**: each app creates its own key pair in the Android Keystore (hardware-backed where available: the private key can't be copied off the phone).
- **Certification**: while online, the app sends its public key to the API; a Lambda checks it and asks KMS to sign a short-lived **device certificate** (valid 24 h).
- **Every warning is signed** by the device key and carries the certificate. Receivers verify both offline against the built-in AWS public key. A warning without a valid chain is ignored on the radio path and rejected by AWS.
- Further protections:
  - **Replay protection**: each warning carries a timestamp and sequence number; old or repeated ones are dropped.
  - **Plausibility checks**: the warning's position must be near the relaying phone's own position (radio range), and the sender's speed and heading must be physically possible.
  - **Revocation**: AWS keeps a list of revoked device keys (abuse reports); phones download it when online.
  - **Rate limits**: one device key can't raise more than a few hazards per hour; AWS throttles the rest.
  - **Corroboration**: a hazard confirmed by a second independent device (a car behind that also stops) is upgraded and shown with higher confidence.
  - **Key attestation (stretch)**: Android Key Attestation proves the key lives in genuine phone hardware before AWS certifies it.
- Bluetooth broadcasts are too small for full signatures (31 bytes). They act as a fast "hazard nearby, verifying" alert; the full signed warning follows over Nearby Connections or Wi-Fi Aware. Where the phone supports Bluetooth 5 extended advertising (up to 255 bytes), the signed warning goes in the broadcast itself.
- Honest limit: this blocks casual fakes and replays; a determined attacker who takes a real app apart could still misuse their own device key until it is revoked.

### 12.6 Cut order if time runs short (Phase B)
Wi-Fi Aware → key attestation → Nearby Connections (keep Bluetooth) → corroboration.
Never cut: the Android app, confirmed-crash rule, SMS + escalation, signed warnings on the AWS path, the Bluetooth relay, the video.

## 13. B0: refine the existing product (before Phase B)

Goal: the web product should look and work at the level of incident.io and zero.university: white, calm, neatly laid out, minimal colour, fast, fully bilingual.

### 13.1 Design direction
- **White is the primary colour.** Near-black text, soft greys, hairline borders, generous whitespace.
- **One accent colour** (signal amber), used sparingly: main buttons and key numbers. Red appears only for a crash, green only for "road clear".
- **Typography**: an elegant serif for big headlines (incident.io style) and a clean sans-serif for everything else, both self-hosted (no Google Fonts calls). Hindi uses Noto Sans Devanagari.
- **One memorable interactive moment** (zero.university style): the landing page opens in fog that clears as you scroll, while the story counts down the seconds to a pile-up.
- **Exception: the Drive screen stays dark while driving.** A white screen dazzles a driver at 6 AM in fog. It's a high-contrast dark "road mode", entered from a white setup screen.

### 13.2 Screens
1. **Landing page as a story**:
   - hero ("In fog, the first crash is survivable. The pile-up is what kills.");
   - a "6:04 AM" scroll timeline (crash → 4 s → 20 s pile-up, vs FogMitra warning in 0.2 s);
   - how it works in 3 steps;
   - live proof (measured relay time, opposite carriageway silent);
   - built on AWS (architecture diagram, each service's one job);
   - privacy and safety (anonymous IDs, signed warnings);
   - roadmap (the native app);
   - FAQ and honest limits;
   - footer with credits.
2. **Try it**: a product-demo panel. Light map on the real Yamuna Expressway, three car cards, and a clean timestamped event timeline.
3. **Drive**: white setup screen with a live checklist (sound, location, motion sensor, contacts), each ticking green when ready; then dark road mode with one huge status and a Hindi or English voice.
4. **Contacts**: cleaner add/confirm flow, ready for phone numbers in B3.
5. **Acknowledge page and alert email**: restyled to match, bilingual.
6. **Download page**: placeholder now, filled in by B1.

### 13.3 Hindi everywhere
- Today the Hindi button only changes the spoken voice. Every on-screen string moves into English and Hindi dictionaries (warnings, buttons, help text, errors, landing page).
- The language choice is remembered, and the page's language tag is set for screen readers and fonts.
- A test fails if any text exists in one language but not the other.

### 13.4 Performance (measured before and after)
- Today: one 1.68 MB JavaScript file loads for every page, even the landing page, which has no map.
- Split by page: the landing page loads without the map and messaging libraries; they load only on Try it and Drive. Result: the landing page's text and layout load in about 97 KB compressed (was 1.68 MB uncompressed for every page).
- The 3D hero (three.js, about 250 KB compressed) streams in after the page is readable, pauses when scrolled away, and is skipped where WebGL is unavailable. The story runs on real time, so slow phones never drag it out.
- If a new version is deployed while a tab is open, the app reloads once instead of showing a blank page.
- Compress text files from our web Lambda (gzip/brotli); keep long-term caching for versioned files.
- A service worker keeps the app shell and voice clips available offline (also needed in tunnels and fog with weak signal).
- Load only the selected language's voice clips; connect to AWS earlier on Drive and Try it.
- Targets (Lighthouse, mobile): Performance ≥ 90, Accessibility ≥ 95, Best Practices ≥ 95.

### 13.5 Code review fixes
- Clean up timers when screens close (a 1-second timer in the vehicle engine never stops).
- Move shared pieces (labels, status dots) into shared components.
- Clear error states: config failed to load, offline banner, AWS reconnecting.
- Accessibility: warnings announced to screen readers, full keyboard focus, respect "reduced motion", 44 px touch targets, colour contrast checked.
- Security: restrict the map key to our website's address and localhost.

### 13.6 Order, each with your review
B0.1 design system and Hindi dictionaries → B0.2 landing page → B0.3 Try it → B0.4 Drive and contacts → B0.5 acknowledge page and email → B0.6 performance and code fixes, with Lighthouse before/after.
Estimate: about 5–6 hours. B0.1 includes one landing-page hero for you to approve before the rest follows its style.

## 14. Roadmap: the native app (emphasise in the README, video and pitch)
The hackathon app wraps the web code with Capacitor so it can ship by Sunday. The next version is a **native Android app built from scratch in Kotlin**:
- **Native APIs directly**: sensors, location, Bluetooth, Nearby Connections, Wi-Fi Aware and SMS, with no web layer in between.
- **Lower battery use**: a lightweight foreground service, batched sensor reads, and no browser engine running.
- **Works with the screen locked**: crash detection, warnings and the radio relay keep running in the background.
- **Faster**: native startup, lower warning latency, and smoother maps.
- **Hardware-backed security**: keys in Android Keystore/StrongBox with key attestation.
- **Crash SMS sent with no tap**: once FogMitra is on the Play Store under a verified developer account, it qualifies as an emergency and safety app for the SMS permission. The crash SMS then goes to every emergency contact automatically the moment the countdown ends, even if the driver can't touch the phone. Today's build (installed from the website) has the SMS ready in Messages, sent with one tap.
Further along: an iPhone app, Android Auto, fleet dashboards for truck and bus operators, and integration with highway authorities' helplines and road signs.
The README, the last 15 seconds of the video, and the pitch show this roadmap clearly.

## 15. Phase B: the Android app (approved Dec 19, early morning)

These override section 12 where they conflict.

### 15.1 Timeline (IST)
- Dec 19, daytime: B1, then B2. Dec 19, night: B3, then B4.
- Dec 20 morning: buffer, writeup, final deploy. **Code freeze Sunday Dec 20 at 11 AM.**
- Video recorded by **6 PM**, submission by **9 PM** (portal closes at midnight).
- Each stage: build → the user tests on the phone → commit message approved → push.

### 15.2 B1: Android app and download page (about 3 h)
- Capacitor wraps the existing web build. The web files are bundled in the app, so it opens with no signal; it talks to AWS directly. The runtime config (`config.json`) is fetched from the live site and cached for offline use.
- The app opens straight into Drive and Contacts (the landing page and Try it stay on the website). Motion sensors work inside the app without Chrome's site setting.
- App id `com.fogmitra.app`, name FogMitra, icon from the round blue logo.
- Release APK signed with a keystore kept in `.private/` (gitignored, never committed).
- **Download page** on the website (`#/download`): QR code, install steps, SHA-256 checksum. The APK is served from the existing site bucket.
- The user installs from the download page (they chose this over USB debugging).
- Done when the app is on the phone and a demo crash in the app warns a second device through AWS.

### 15.3 B2: crash handling like a real product (about 3 h)
1. **Warn only on a confirmed crash** (section 12.2). Today an impact alone (`CRASH_SUSPECTED`) already reaches the cars behind as "Sudden stop"; after B2 a bare spike stays on the phone and the cars behind hear one "Crash ahead".
2. **SMS from the driver's own SIM**: when the 10 s countdown ends, the phone texts **all contacts at once** (name, time, map link), sent silently by a small native add-on. Contacts get an optional phone number, stored only on the phone. **Simplification of 12.3**: the one-at-a-time escalation stays email-only via Step Functions, as the backup.
3. **112 button** opens the dialer with 112 filled in; the user presses call. FogMitra never calls or texts 112 by itself, and never in testing.
4. One permissions checklist: location, sound, SMS, Bluetooth.
- **Stretch, first to cut**: detection with the screen **locked** (needs a native background service). Drive mode keeps the screen on.

### 15.4 B3: offline Bluetooth relay (about 4 h, hard stop) — the hero shot of the video
- Phone A crashes in airplane mode with Bluetooth on; phone B, also offline, says "Crash ahead" within about a second.
- A small native add-on broadcasts and scans Bluetooth LE (no ready-made plugin can broadcast). Payload about 20 bytes: hazard type, position, heading, age, hop count, id.
- Receivers run the same "is it behind me?" check as the AWS path and speak the warning, marked "via a nearby phone".
- Relay up to 3 hops, duplicates dropped by id.
- Optional: the first phone with signal uploads the hazard to AWS (first to cut).
- Demo mode for filming indoors: simulated positions on the Yamuna Expressway (labelled as simulated); the radio is real.
- Test phones (confirmed Dec 19): **Samsung Galaxy M17 on Android 17** and **Samsung Galaxy M32 on Android 13**.
  - Use classic 31-byte Bluetooth LE broadcasts only: the M32 may not support Bluetooth 5 extended advertising, so don't rely on it.
  - Both are Android 12+, so ask only for "Nearby devices" (BLUETOOTH_SCAN / ADVERTISE / CONNECT). The old Android 11 path (location permission to scan) isn't needed.
- If it doesn't work by the cutoff, film what works; the relay heads the roadmap.

### 15.5 B4: signed warnings on the AWS path (about 2.5 h)
- Each phone and each browser makes its own signing key (WebCrypto ECDSA P-256, non-extractable). AWS KMS (11th service) signs a 24 h certificate for it; every event to AWS is signed; the Lambda rejects forged or replayed events. Try it keeps working (browsers use the same scheme).
- Cost: one KMS key, about $1 a month prorated; deleted in the post-hackathon cleanup.
- The Bluetooth path stays unsigned (a broadcast holds about 31 bytes); radio-heard warnings are labelled as such.

### 15.6 Sunday morning, before the freeze
Buffer; acknowledge-page restyle (45 min, only if it appears in the video); README and writeup (problem, build, where AWS fits, AI tools); lock the map key to the website's address (15 min); final deploy; then video script, recording, submission.

### 15.7 Cut order
1. Uploading Bluetooth-heard warnings to AWS → 2. screen-locked detection → 3. B4 signing → 4. relaying beyond 1 hop.
Never cut: the app, the confirmed-crash rule, SMS, the direct Bluetooth warning, the video. (B4 moved below "never cut" deliberately: the Bluetooth demo is worth more on camera.)

### 15.8 AWS changes
Only inside the FogMitra stack: the APK in the existing site bucket; one KMS key and one API route (B4). The EC2 instance, the Amplify app and anything else outside the stack are never touched.

## 16. Current state and handoff (Dec 19, early morning)

- **Web app: done and live.** Landing page (3D hero), Try it, Drive, contacts, full Hindi. Last web commit `4528a2b`. The live URL is the stack output `FogMitra.Url`.
- **Deploy**: `npm run build` in `web/`, then in `infra/`: `AWS_PROFILE=fogmitra AWS_REGION=ap-south-1 npx cdk deploy FogMitra`. Credentials are short-lived: the user runs `aws login --profile fogmitra` when they expire; Claude never handles keys. Run `cdk diff` first and confirm only expected resources change.
- **PC tooling for B1**: Java 21 (`JAVA_HOME` set); Android SDK at `%LOCALAPPDATA%\Android\Sdk` with platforms 34 and 36, build-tools 34–36, adb (not on PATH; `ANDROID_HOME` not set). About 160 GB free on D:.
- **Next: B1** (section 15.2).
- **Remaining B0 items** (most deferred, see 15.6): acknowledge page and alert email restyle (English only, plain today), download page (now part of B1), gzip/brotli in the web Lambda, service worker (after the hackathon), map key referrer lock, Lighthouse.
- **Reminders**:
  - The roadmap says "Android app: Built"; that is true only once B1 ships.
  - Paste the YouTube link into `web/src/site.ts` (`VIDEO_URL`) when the video is up; `REPO_URL` is already set.
  - Commit messages carry no Claude co-author line (the README credits Claude Code).
  - Check every UI change with screenshots at 1920×910 (the user's laptop), 1280×800 and a phone width before reporting it done.
