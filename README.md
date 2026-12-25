# Draft Coach for MLBB

A mobile-first PWA for practising and planning Mobile Legends drafts: bans, picks, counters, builds and a full analysis of both teams. It works offline after the first visit.

## Run it

Needs Node 22 or newer.

```sh
npm install
npm run dev       # development
npm test          # rules, recommendations, builds and analysis
npm run build     # type check, then a static site in dist/
npm run preview   # serve dist/ to try install and offline use
```

`dist/` is a static site with relative paths, so any HTTPS host works. HTTPS is required for installing and offline use.

- **Android:** open it in Chrome, then menu > Install app.
- **iPhone:** open it in Safari, then Share > Add to Home Screen.

## Update the data for a new patch

```sh
npm run data:sync    # fetch heroes, stats, matchups, builds, items and images
npm run data:check   # check the saved data again
```

The patch, new heroes and reworked skills are picked up automatically. If a check fails, the old data is kept. `.github/workflows/refresh-data.yml` does this daily, but GitHub only runs scheduled jobs from the default branch. Your host must redeploy when the commit lands.

Skill tags are read from skill text by the rules in `scripts/mechanics.mjs`. Correct a misread hero in `OVERRIDES` there.

## Where the information comes from

Data comes from the [Rone Arena API](https://arena.rone.dev), an unofficial service that republishes Moonton's public statistics. The app labels each claim:

| Label | Meaning |
|---|---|
| Match data | Real match statistics |
| Moonton | Listed or written by Moonton |
| Skills | Worked out from current skill descriptions |
| Estimate | This app's judgement: tiers, scores, ratings, boots, finishing and counter items |

Known limits:

- Win, pick and ban rates cover only days since the current patch, so samples are small just after a patch.
- Moonton does not publish the dates behind matchup and build figures. They may include earlier patches.
- Ranked bans happen in blind rounds: both teams ban at once, two players each, so both can hit the same hero. This was reported by a player. Other draft orders come from community sources, not a Moonton rulebook. Edit `MODES` in `src/engine/draft.ts` if they change.
- The win estimate (`src/engine/winrate.ts`) adds up hero win rates, matchups, synergy, line-up gaps and likely remaining picks. It has not been calibrated against real match results, so it is held back and kept between 25% and 75%.
- The early, mid and late percentages (`src/engine/stages.ts`) move that estimate by how much more or less each hero wins in matches that end after 10 to 12, 14 to 16 and 18 to 20 minutes. The three stages average out to the win estimate, and are just as uncalibrated.
- Team line-ups (`src/engine/squad.ts`) use the heroes shown beside each of our players on the draft screen (`src/live/team.ts`), their lanes and what is still open, and are ranked by the same win estimate. Player names are never read; only the colour of a name is used to find your own row.
- The match plan (`src/engine/plan.ts`) is made once from both line-ups. Ambush skills and cooldowns come from the skill text. It never uses anything from a running match.
- The after-match review (`src/engine/review.ts`) uses numbers the player types in. Its limits, such as 3.5 deaths per 10 minutes, are rules of thumb, not Moonton statistics. Reviews stay on the device.
- Best picks are sorted by the win estimate after the pick. Heroes that lose to the enemy picks taken together, do not fit an open lane or are at high risk come after all others, so patch strength alone never puts a hero on top.
- Risk labels on safe picks compare a hero with the others still open.

## Terms

The data service requires visible credit and allows non-commercial use only without written permission. Contact its owner before adding adverts, paid features or using it in a company product. Portraits, icons and game text belong to Moonton. This project is not affiliated with Moonton.

## Code map

- `scripts/`: data download, checks and skill reading
- `src/engine/`: draft rules, matchups, recommendations, builds, analysis. No UI code.
- `src/ui/`: screens
- `src/store.ts`: saved drafts, builds and preferences (this device only)

## Android app (automatic tracking)

`android/` is a small app that opens this site and, after the player agrees, lets it look at the screen during a draft. It only reads: it cannot tap, and it does not touch the game. Pictures stay on the phone.

- Hero recognition and tracking live in `src/live/`, so most fixes reach the app through a normal site update.
- `LAYOUT` in `src/live/layout.ts` holds the slot positions, measured on Legend draft screens from one phone. Bans are matched to the round hero icons and picks to the taller artwork in `public/img/pick`. The app loads both from one packed image, `src/live/reader.webp`; `npm run data:sync` rebuilds it, or run `node scripts/make-sheet.mjs`. That file also holds every hero name in Liberation Sans, so that font must be installed when it is rebuilt.
- Heroes that team mates only asked for are ignored: until a slot is locked its panel is darker and the picture has about half its strength. After the draft the names on the loading screen (`LOADING`) correct the final picks, even under skins.
- The app starts the draft, sets the mode from the number of bans and works out who picks first. Unsure readings are left empty, and corrections made by hand are never overwritten.
- `test/fixtures` holds slot areas cut from real screens, without player names.
- Build with JDK 17 or newer and the Android SDK (API 35): `cd android && gradle assembleDebug`.
- Moonton has not said whether screen-reading helpers are allowed, so using it may put a game account at risk.
