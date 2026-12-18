# FogMitra

> In fog, the first crash is survivable. The pile-up is what kills. **FogMitra tells the cars behind.**

**Live app:** https://au47cadzq4.execute-api.ap-south-1.amazonaws.com · **Demo video (under 3 min):** _VIDEO_URL_

A family is driving home on the Yamuna Expressway at 6 AM. Visibility is 30 metres. 800 metres ahead, a car has just hit a truck. They cannot see it, and nobody can tell them in time.

FogMitra runs in the browser on the phones of drivers like them. When one phone detects a crash, a hard brake or a car stopped on the road, phones **approaching on the same carriageway** hear a spoken warning in Hindi or English, within about a second. Traffic on the other side of the divider stays silent.

## What it does

| | |
|---|---|
| **Crash relay** | Motion sensors catch the impact; cars behind hear "Crash 800 metres ahead, slow down." |
| **Hard-brake relay** | Sudden braking ahead is relayed before you can see brake lights. |
| **Stopped-vehicle beacon** | A car stopped on the road warns approaching drivers until it moves. |
| **Golden-hour call-out** | After a crash, a 10-second "I'm OK" countdown; if not cancelled, emergency contacts are alerted in turn. A one-tap 112 button is always on screen. FogMitra never dials 112 by itself. |

## How it decides (the engineering)

- **Warn first, confirm later.** An impact is relayed at once as "sudden stop ahead" (a false alarm costs little). Family is contacted only after the countdown (a false alarm costs a lot).
- **Who is behind?** Hazards are published to map cells (geohash). Each phone decides locally: within range, ahead of me (±35°), my heading matches the hazard vehicle's heading (±35°, so not the opposite carriageway). Local decisions keep latency low and locations private.
- **Crash or dropped phone?** Crash = impact spike AND moving above 25 km/h just before AND near zero within 6 s. A dropped phone has the spike, not the speed pattern.
- **Hazards expire.** 10 minutes for crashes and stopped vehicles, 2 minutes for hard brakes, or as soon as the car moves on.
- **Anonymous by design.** No account. A new anonymous AWS identity every session; each phone can only publish as itself.

## Where AWS fits

_(table filled in as services land)_

## Run it

```bash
npm install
npm test                       # geo logic, backend decisions, infrastructure assertions
npx tsx scripts/gen-audio.ts   # Polly voice clips
npm run build -w web
cd infra && npx cdk deploy     # needs AWS credentials
npm run smoke -w sim           # end-to-end: three cars through the deployed stack
```

## Known limits

- It helps only where other drivers also run it.
- The web app must stay open on screen: browsers cannot read sensors in the background.
- No real highway crash test; the classifier is tuned on recorded everyday traces and replayed scenarios.
- GPS heading is unreliable below about 10 km/h; the last good heading is held.
- Needs mobile data; fog stretches with no signal get no warning.
- Indian carriers block SMS from senders not registered on TRAI DLT, so contacts are also alerted by email.

## Built with

Claude Code (AI coding assistant) was used throughout this project.
