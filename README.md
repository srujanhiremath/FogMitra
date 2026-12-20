# FogMitra: A friend in the fog, warning the cars behind a crash.

https://github.com/user-attachments/assets/efe7e9a3-d8a7-40e6-a587-214b7db4caa6

Full quality (1080p) on YouTube: https://youtu.be/SiRYYdyg9f0

> In fog, the first crash is survivable. The pile-up is what kills. **FogMitra tells the cars behind.**

**Live app:** https://au47cadzq4.execute-api.ap-south-1.amazonaws.com
**Demo video (2:50):** https://youtu.be/SiRYYdyg9f0
**Android app:** https://au47cadzq4.execute-api.ap-south-1.amazonaws.com/#/download

FogMitra turns a phone on the dashboard into a crash sensor and a warning receiver. When one phone detects a crash, phones up to 2 km behind it **on the same side of the road** hear a spoken warning in Hindi or English, in about 0.2 s (median, measured on the live stack). Where there is no signal, the warning jumps from phone to phone over Bluetooth. Every warning that goes through AWS is signed on the phone and checked before it reaches anyone. If the driver doesn't tap "I'm OK" within 10 seconds, their emergency contacts are alerted.

Built for WeMakeDevs × AWS Winter Hacks 2026, Dec 17–20.

## The problem

Every winter, dense fog settles on north Indian expressways (the Yamuna Expressway, the Agra–Lucknow Expressway, the Delhi–Meerut stretch) for hours after dawn. Visibility drops to around 30 m while traffic keeps moving at 80 km/h.

The numbers don't work. At 80 km/h a car covers 22 m every second and needs about 70 m to stop (1.5 s to react, then braking at 7 m/s²). In 30 m of fog, a driver reaches a crashed car before their foot reaches the brake. The first crash is usually survivable. The cars that hit it over the next 20 seconds turn it into a pile-up.

The person FogMitra is for: a family driving home on the Yamuna Expressway at 6 AM, 800 m behind a crash they cannot see and nobody can tell them about.

## What it does

| | |
|---|---|
| **Crash detection** | The phone's motion sensor watches for an impact over 2.5 g. It counts as a crash only if the car was moving above 25 km/h just before and comes to a near stop within 6 seconds. A dropped phone or a pothole has the spike but not the speed pattern, and never leaves the phone. |
| **Warnings to the cars behind** | A confirmed crash is relayed through AWS IoT Core. Every phone that receives it decides locally whether it is behind the crash: within 2 km, the crash is ahead (±35° of my heading), and I'm travelling the same direction as the crashed car (±35°), so traffic on the other carriageway stays silent. A car that is stopped (no reliable heading) is warned if the crash is within 500 m. |
| **No signal? Bluetooth relay** | In the Android app, a crashed phone also broadcasts its crash over Bluetooth LE in a 19-byte packet (type, position, heading, age, hop count, id). Every phone that hears it runs the same "is it behind me?" check, warns its driver ("via a nearby phone") and rebroadcasts it, up to 3 hops down the road. It works in airplane mode, with no mobile data at all. |
| **Signed warnings** | Each drive makes its own signing key on the phone (ECDSA P-256, non-extractable). AWS KMS certifies it for 24 hours, tied to the phone's anonymous identity. Every event to AWS is signed; the hazard Lambda checks the certificate, the phone's signature and the event's freshness, and refuses copies, before anything warns the cars behind. |
| **Spoken, hands-free** | Warnings are pre-recorded Amazon Polly clips (voice Kajal, Hindi and Indian English), one per hazard type and distance bucket, cached on the phone so they play instantly. Drive mode needs no touch while moving. |
| **Hard brake and stopped vehicle** | A sudden hard brake is relayed as "Sudden stop ahead" (expires after 2 min); a car stopped on the road warns approaching cars until it moves (expires after 10 min). |
| **"I'm OK" countdown and emergency contacts** | After a crash, a 10-second countdown. If it isn't cancelled, AWS Step Functions emails the driver's contacts one at a time, with the place name and a map link. Each email has an "I'm on it" link; no response in 90 s moves to the next contact. The Android app also sends a crash SMS with the place and a map link to every contact from the driver's own SIM: it is ready in Messages the moment the countdown ends and goes with one tap, with no mobile data needed. |
| **112 button** | A large "Call 112" button is always on the Drive screen and the countdown. It opens the phone's dialer with 112 filled in; the driver presses call. **FogMitra never calls or texts 112 by itself.** |
| **Try it** | A three-car demo on the website: three anonymous phones connect to AWS IoT Core from one browser. Car A crashes, car B (behind, same side) hears the warning with the measured relay time, car C (oncoming) stays silent and shows why. Positions are simulated on the real Yamuna Expressway geometry; the messages are real, and signed the same way as the app's. |
| **Android app** | The same app wrapped with Capacitor, installed from the website's [download page](https://au47cadzq4.execute-api.ap-south-1.amazonaws.com/#/download) (QR code, install steps, SHA-256 checksum). Motion sensors work without Chrome's site setting, it opens with no signal, carries the Bluetooth relay, and shows a banner when a newer version is published. A **Demo road** mode places two phones on the expressway, one behind the other, so the whole flow can be shown at a desk. |
| **Hindi and English** | Every on-screen string and every spoken warning exists in both languages; a test fails if one is missing. |

### Measured on the live system

Three phones on AWS IoT Core in Mumbai (ap-south-1), December 2026, with signing on: median **157 ms** from crash to warning on the phone behind (slowest run 184 ms), the car behind warned in **20 of 20** runs, **0** warnings to the opposite carriageway. The website's Try it shows the measured time on every run.

## How it decides

- **Warn the cars behind on a confirmed crash, contact family after the countdown.** The cars behind are warned the moment the crash is confirmed, not after 10 s: even if the driver is fine, their car is stopped in fog, and 10 s at 80 km/h is 220 m. Family is contacted only if the driver doesn't tap "I'm OK", because a false alarm there costs much more.
- **Who is behind?** Hazards are published to map cells (geohash precision 5, about 4.9 km). A phone subscribes to its own cell and the 8 around it, then filters each hazard itself. Filtering on the phone keeps latency low and means no server ever needs to know who is near whom.
- **One crash, one incident.** The Step Functions execution is named after the device and the minute of the crash, so a repeated SOS for the same crash is rejected by Step Functions instead of alerting the contacts twice.
- **Hazards expire.** 10 minutes for crashes and stopped vehicles, 2 minutes for hard brakes, or as soon as the car moves again. DynamoDB TTL removes them.
- **Only genuine warnings.** An event counts only with a valid KMS certificate for that same phone, a valid signature, a send time within the last 5 minutes, and a body AWS has not seen before (a DynamoDB conditional write keyed on the event's hash). Refused events are counted in CloudWatch by reason.
- **Anonymous.** No account. Each session gets a new anonymous AWS identity from Cognito, and the IoT policy lets a phone publish only on its own topics, so it cannot post as another device.

## Architecture

```
 Phone (web app or Android app)                                   Phones behind
   motion sensor + GPS ─ ─ ─ ─ ─ Bluetooth LE, up to 3 hops ─ ─ ─ ─►(same carriageway)
   signing key (P-256)
        │  MQTT over WebSocket, signed with                               ▲
        │  anonymous Cognito credentials                                  │  fogmitra/hazard/{cell}
        ▼                                                                  │
  AWS IoT Core ──IoT rule──► Lambda "hazard" ──► DynamoDB (hazards, TTL) │
        │                         │   └──────────► IoT Core publish ──────┘
        │ (failed rule → SQS DLQ) │
        │                         └── on SOS ──► Step Functions "emergency"
        │                                           │  for each contact, in order:
        │                                           ▼
        │                               Lambda "notify" ──► Amazon Location (place name)
        │                                     │          └► SNS email to contact
        │                                     └── waits up to 90 s for the task token
        │
  API Gateway HTTP API ──► Lambda "api": contacts, "I'm on it" link (returns the task token), hazards
                      ├──► Lambda "cert" (IAM auth) ──► AWS KMS: 24 h certificate for the phone's key
                      └──► Lambda "web": serves the app and APK from a private S3 bucket
```

### Where each of the 11 AWS services fits

| AWS service | Its job in FogMitra |
|---|---|
| **AWS IoT Core** | The real-time link. Phones publish events on `fogmitra/event/{id}` and subscribe to `fogmitra/hazard/{cell}`. An IoT rule routes every event to the hazard Lambda. |
| **Amazon Cognito** (identity pool, unauthenticated) | Short-lived anonymous credentials for each phone, scoped by IAM so it can connect and publish only as itself and only read hazard topics. |
| **AWS Lambda** (Node 22, arm64) | `hazard` checks each event's signature, decides what it means and publishes it to the right map cell; `notify` emails one contact and stores the task token; `api` handles contacts, acknowledgements and the hazard list; `cert` certifies a phone's signing key; `web` serves the website and APK. |
| **Amazon DynamoDB** | One table with TTL: active hazards per map cell, each device's current hazard, contacts' acknowledgement codes, the incident record. |
| **AWS Step Functions** | The emergency lifecycle: record the incident, email contact 1, wait for "I'm on it" with a task token (90 s timeout), move to the next contact, close as acknowledged or unacknowledged. |
| **Amazon SNS** | Emails contacts. Each contact confirms their subscription once; a per-contact filter policy makes sure each alert reaches only the intended person. |
| **AWS KMS** | An asymmetric P-256 key that never leaves KMS signs each phone's 24-hour certificate; the hazard Lambda checks certificates against its public key. |
| **Amazon API Gateway** (HTTP API) | `POST /cert` with IAM authorisation (the phone signs the request with its Cognito credentials), contacts, the "I'm on it" link in the email, the hazard list, and the HTTPS front door for the website (phone sensors need HTTPS). |
| **Amazon S3** | Private bucket holding the web app, the Polly voice clips and the Android APK, served through the `web` Lambda. |
| **Amazon Location Service** | Map tiles in the web app (API key restricted to map actions), reverse geocoding for the place name in the contact email, and the real road geometry of a 17 km Yamuna Expressway stretch (Routes API) used for the demo cars. |
| **Amazon Polly** | Neural voice Kajal speaks every warning in Hindi and Indian English. The clips are generated once (`scripts/gen-audio.ts`) and cached on the phone. |
| **Amazon SQS** | Dead-letter queue: an event the IoT rule fails to deliver is kept for 14 days, not lost. |
| **Amazon CloudWatch Logs** | Logs for every Lambda and the state machine, kept two weeks. |

All infrastructure is one AWS CDK stack in TypeScript ([infra/lib/stack.ts](infra/lib/stack.ts)), deployed to ap-south-1 (Mumbai). The geo logic ([packages/geo](packages/geo)) is one TypeScript package shared by the phone, the Lambdas, the simulator and the tests, so the "is this hazard behind me?" check is the same code everywhere.

The website is served through API Gateway and a Lambda from a private S3 bucket because CloudFront and Amplify Hosting were not yet available on this new AWS account.

## Roadmap

1. **A native Android app in Kotlin, on the Play Store.** Sensors, location, Bluetooth and SMS directly, with no web layer in between. A light foreground service keeps crash detection, warnings and the radio relay running with the screen locked, with lower battery use and faster start-up. Signing keys move into Android Keystore/StrongBox with key attestation. As a verified emergency and safety app on the Play Store, the crash SMS goes to every contact automatically the moment the countdown ends, with no tap.
2. **A stronger offline relay.** The Bluetooth relay starts from the phone's last known position the moment a drive begins, before the first satellite fix. The first phone back in signal uploads what it heard to AWS, so the warning also reaches cars further back. Bluetooth packets carry a compact signature, and Nearby Connections and Wi-Fi Aware extend the range between cars.
3. **Fog-aware range from live visibility data.** The warning range already widens in code when visibility drops; a live visibility feed for each highway stretch switches it on.
4. **SMS from AWS too.** With sender registration on TRAI DLT, AWS sends the contact SMS alongside the email.
5. **Tuning on real crash data** with fleet partners, building on today's thresholds from everyday handling and replayed scenarios.
6. **Production hosting.** CloudFront in front of the site and the map key locked to FogMitra's domain.
7. **Fleets and highway authorities.** Truck and bus fleets for fast coverage of a highway, an iPhone app, Android Auto, highway patrol alerts and roadside signboards.

FogMitra is an extra warning that works alongside careful driving. Drive to the conditions.

## Run and deploy

Needs Node 20+ (22 recommended), and for deploys an AWS account and the AWS CLI.

```bash
npm install
npm test                         # geo logic, backend decisions, CDK assertions, web tests
npm run typecheck
npm run dev -w web               # local web app (reads web/public/config.json)
```

Deploy to your own AWS account (ap-south-1):

```bash
npx tsx scripts/gen-audio.ts     # Polly voice clips into web/public/audio (skips existing)
npm run build -w web
cd infra
npx cdk diff FogMitra            # check what will change
npx cdk deploy FogMitra --outputs-file ../cdk-outputs.json
cd ..
```

Android app (needs Java 21 and the Android SDK):

```bash
node scripts/build-apk.mjs       # builds and signs the release APK into dist-apk/ (signing key in .private/, not in the repo)
node scripts/publish-apk.mjs     # uploads it and latest.json to the site bucket; appears on #/download
```

CI (`.github/workflows/ci.yml`) runs the type check, all tests and `cdk synth` on every push.

## Repo layout

```
packages/geo/   shared geo logic: geohash, "is it behind me?", crash/brake/stop detector, Yamuna Expressway geometry
services/src/   Lambdas: hazard, cert, notify, api, web; pure decision logic in decide.ts, event checks in signing.ts
infra/          the CDK stack and its assertion tests
web/            React + Vite + TypeScript app (landing, Try it, Drive, download page) and the Capacitor Android project with its Bluetooth plugin
sim/            end-to-end checks against the deployed stack
scripts/        Polly clip generation, APK build and publish
```

## AI tools used

Developed with Claude Code as a programming partner.

## Credits and licences

- Fonts: Instrument Serif, Inter, Noto Sans Devanagari (SIL Open Font License), self-hosted via Fontsource.
- Icons: Lucide (ISC License).
- Maps: MapLibre GL JS (BSD-3-Clause) with Amazon Location Service tiles. Map and road data © AWS, HERE.
- 3D: three.js (MIT), React Three Fiber (MIT).
- Voice: Amazon Polly (voice Kajal), generated for this project.
- Messaging: MQTT.js (MIT). Android shell: Capacitor (MIT).

Demo video:

- Narration: the team lead's own voice, generated with ElevenLabs from a recording of it.
- Opening footage (Pexels, free to use): "Night Drive Through Foggy Highway Scene" by musafirdost08, "Traffic on Highway in Fog" by Raziuddin Farooqi, "Dense Fog on Busy Highway Traffic" by Grigoriy Bunkov, [Pexels video 36480475](https://www.pexels.com/video/36480475/), "An Out Of Focus Footage Of Emergency Lights" by Daniel Absi.
- Music (Pixabay Content License): "Tension Documentary" by AtlasAudio, "So Fresh" by Cosmonkey.
- Sound effects (Pixabay Content License): Universfield, SoundReality, DRAGON-STUDIO.
- Headlines shown: The Week / PTI, The Tribune, Awaz The Voice / ANI, ThePrint / PTI. The figure of 17,015 deaths is from the Ministry of Road Transport and Highways, Road Accidents in India 2025, Table 3.8.
- Phone footage, screen recordings and graphics were made for this project.
