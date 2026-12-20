# FogMitra: A friend in the fog, warning the cars behind a crash.

**Live app:** https://au47cadzq4.execute-api.ap-south-1.amazonaws.com · **Video:** https://youtu.be/SiRYYdyg9f0 · **Code:** https://github.com/srujanhiremath/FogMitra

## The problem

Every winter, dense fog covers north Indian expressways for hours after dawn. Visibility falls to about 30 m while traffic keeps moving at 80 km/h. At that speed a car needs about 70 m to stop, so a driver reaches a crashed car before they can brake. The first crash is usually survivable; the cars arriving over the next 20 seconds turn it into a pile-up. Nobody can tell the drivers behind in time.

## What we built

FogMitra turns a phone on the dashboard into a crash sensor and a warning receiver. It runs as a website (Drive mode) and as an Android app installed from the site's download page.

- **Crash detection.** An impact over 2.5 g counts only if the car was moving above 25 km/h just before and stops within 6 seconds. A dropped phone or a pothole never leaves the phone.
- **Warnings to the right cars.** A confirmed crash goes through AWS to phones nearby. Each phone decides for itself whether it is behind the crash: within 2 km, crash ahead, same direction of travel. Oncoming traffic stays silent. The warning is spoken in Hindi or English, so the driver never looks at the screen.
- **No signal needed.** In the Android app the crash also goes out over Bluetooth LE. Every phone that hears it runs the same check, warns its driver and passes it on, up to 3 hops, even in airplane mode.
- **Only genuine warnings.** Each drive makes its own signing key on the phone; AWS KMS certifies it for 24 hours. Every event is signed, and AWS refuses forged, stale or repeated ones before anyone is warned.
- **Speed.** On the live stack: median 157 ms from crash to warning on the phone behind; 20 of 20 runs warned; no warnings to the opposite side.
- **Emergency contacts.** After a crash, a 10-second "I'm OK" countdown. If it isn't cancelled, contacts are emailed one at a time with the place name, a map link and an "I'm on it" link; no response in 90 s moves to the next contact. The Android app also sends a crash SMS to every contact from the driver's own SIM, with one tap and no mobile data needed. A "Call 112" button opens the dialer; FogMitra never calls or texts 112 by itself.
- **Try it.** A three-car demo on the website: car A crashes, car B behind is warned, oncoming car C stays silent and shows why. Positions are simulated on real Yamuna Expressway geometry; the AWS messages are real.

No account is needed, and each session gets a new anonymous identity.

## Where AWS fits

One AWS CDK stack in ap-south-1 (Mumbai), with 11 AWS services:

- **AWS IoT Core** carries events and warnings over MQTT. An **IoT rule** sends each event to a **Lambda** that decides what it means, stores the hazard in **DynamoDB** with a TTL and publishes it to the right map cell. Failed deliveries land in an **SQS** dead-letter queue.
- **Amazon Cognito** gives each phone short-lived anonymous credentials; IAM lets it publish only as itself.
- **AWS Step Functions** runs the emergency escalation with a task token per contact and a 90-second timeout; **Amazon SNS** sends the emails. The execution is named after the crash, so a repeated SOS can't alert anyone twice.
- **AWS KMS** certifies each phone's signing key through a `/cert` route with IAM authorisation; the hazard Lambda checks every event against it and DynamoDB refuses repeats.
- **Amazon API Gateway** serves contacts, the acknowledgement link and the website from a private **S3** bucket.
- **Amazon Location Service** provides the map, the place name in the email and the real road geometry for the demo. **Amazon Polly** recorded every warning in both languages; phones cache the clips.

## What's next

A native Kotlin app on the Play Store that keeps detection and the Bluetooth relay running with the screen locked, sends the crash SMS with no tap and keeps keys in Android Keystore. Then a longer-range offline relay that uploads what it heard once back in signal, fog-aware warning range from live visibility data, tuning with fleet partners, and truck and bus fleets with highway authorities for coverage.

## AI tools used

Developed with **Claude Code** (Anthropic) as a programming partner, for planning, code, tests, infrastructure and documentation. The demo video's narration is the team lead's own voice, generated with ElevenLabs. FogMitra uses no generative AI at runtime: detection, the "behind me?" check and escalation are plain, tested code.
