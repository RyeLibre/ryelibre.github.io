# Hilltop Firefight: Google Play kit

Everything here is ready to paste or upload into Google Play Console. Creating the developer account, paying its fee, accepting Google's terms and pressing Submit are steps only the account owner can do.

## 1. App bundle (.aab)

GitHub Actions builds it on every change to the game (workflow "Hilltop Firefight — Android build + virus scan"). Download it from the run's artifacts as **HilltopFirefight-play-bundle**.

- Package name: `net.ryelibre.hilltop` (permanent once published)
- Version: 1.1 (versionCode 2), targets Android 16 (API 36), runs on Android 7.0 and newer
- Play only accepts a bundle signed with your **upload key**. Add these four repository secrets and the next build is signed:
  `HF_UPLOAD_KEYSTORE_B64`, `HF_UPLOAD_STORE_PASSWORD`, `HF_UPLOAD_KEY_ALIAS`, `HF_UPLOAD_KEY_PASSWORD`.
  To make a key yourself on any computer with Java:
  ```
  keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
  base64 -w0 upload.jks > upload.jks.b64
  ```
  Keep `upload.jks` and its passwords somewhere safe and private. Never commit it to this repository. Turn on **Play App Signing** when you create the app (the default), so Google keeps the final signing key and a lost upload key can be reset.

## 2. Store listing

**App name** (30 max): Hilltop Firefight

**Short description** (80 max):
Hold your hilltop. Trench warfare across the valleys of Kachin State.

**Full description:**
```
Hilltop Firefight is a front-line shooting game set in the hills of Kachin State. From your trench you face an enemy post on the next hilltop, 150 to 250 metres across the valley. Duck, peek, aim and fire before they pin you down.

• 27 levels: tea-covered hills at sunrise, monsoon rain, snow, night fighting under flares, jade mines, a river flotilla, a train station, an airport and more
• Most things react when you shoot them: dry grass, straw roofs and trees catch fire and the fire spreads, earth and walls take bullet holes, and an RPG leaves the ground scorched
• Attack helicopters that turn and bank as real 3D models
• Rifle, RPG, flares and a sniper mode
• Short 90-second rounds, a full campaign and an endless mode
• Made for phones: tap to shoot, hold AIM to look down the sights, DUCK and PEEK buttons
• Works offline. No account, no ads.
```

**Category:** Game › Action
**Tags to pick:** Shooter, Military, Offline
**Contact email:** (your email; Play shows it publicly)
**Privacy policy URL:** https://ryelibre.github.io/games/hilltop-firefight/privacy.html (live once this branch is merged)

**Graphics in this folder**
- `icon-512.png`: app icon, 512×512 (Play rounds the corners itself)
- `feature-graphic-1024x500.jpg`: feature graphic
- `screenshot-1.jpg` … `screenshot-6.jpg`: phone and tablet screenshots, 1920×1080 landscape

## 3. Content rating (IARC questionnaire)

Answer truthfully; these are the facts of the game as it is now:
- Category: Game
- Violence: yes, against human characters (soldiers), realistic setting, small figures seen from a distance. Some blood. Hitting civilians is possible and is counted as a penalty.
- Weapons: realistic firearms and explosives (rifle, RPG, grenades).
- Real-world conflict: the game is set in Kachin State, Myanmar, between the Kachin Independence Army and the Burma Army, with real place names.
- Sexual content, nudity, swearing, drugs, alcohol, gambling: none
- Users can interact or share content with each other: no
- Shares location: no. Digital purchases: no.
Expected result is about Teen / PEGI 16 / USK 16. Set **Target audience** to 13+ (or 16+), and answer "No" to "appeals to children".

Note: Google Play reviews apps about real ongoing conflicts more carefully (its "sensitive events" policy). Keeping the description factual, as above, helps.

## 4. Data safety form

- Does the app collect or share user data? **Yes, collected; not shared.**
  - App activity › App interactions: collected (GoatCounter counts each game start), not linked to the user, not used for tracking, purpose: Analytics. Processed ephemerally: no. Required (the user can't turn it off).
  - Device or other IDs: no. Location: no (country is worked out from the connection and not stored).
- Is data encrypted in transit? Yes (HTTPS).
- Can users ask for data to be deleted? Nothing is linked to a person, so choose the option that no user-linked data is kept.
- If you would rather declare "no data collected", remove the GoatCounter tag from the app build first.

## 5. Other Play Console answers

- Ads: **No, my app does not contain ads** (until an ad provider is added)
- App access: all features available without special access
- Government app: no. Financial features: none. Health: no.
- News app: no.
- Countries: your choice. Myanmar availability is up to you.

## 6. Testing before release

New personal developer accounts must run a **closed test with at least 12 testers for 14 days** before they can publish to everyone. Upload the bundle to the Closed testing track first and invite testers by email list or Google Group.
