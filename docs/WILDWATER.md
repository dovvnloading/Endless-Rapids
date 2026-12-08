# Wildwater expansion

Wildwater adds playable hydraulics, new obstacles, deterministic weather fronts,
and a six-course trial ladder while preserving the original classic river.

## What the paddler reads

A rapid has a name, a difficulty grade, an entry and exit, and a navigable channel
(the tongue). Physical class signs mark its approach. The conditions HUD shows
the next reach and its distance, then switches to progress, line guidance, and
stability while inside it. The renderer uses `rapidLineAt` from the simulation
model, so the visual tongue follows the same path that the rules evaluate.

| Pattern | Reach | Main reading task |
| --- | --- | --- |
| Wave train | Glacier Staircase | Read breaking crests and time the brace |
| S-bend | Serpent Run | Anticipate a winding line and cross-currents |
| Boulder garden | The Rock Garden | Thread gaps between rock clusters |
| Chute | Needle Chute | Hold the entry line through accelerating water |
| Eddy field | Devil’s Cauldron | Keep away from whirlpool pull |
| Timber gauntlet | Deadwood Gauntlet | Track moving sweepers and strainers |

The first sector is a gentle introduction. Rapids start in sector 1 (130 m),
occupy four of every five subsequent sectors, and leave recovery reaches.
Grades increase from II to III at 440 m, IV at 1,100 m, and V at 2,200 m.
Each rapid is 74 m long; hazards use five potential rows per rapid sector,
compared with the original three-row layout. Placement can omit a hazard when
there is insufficient safe room rather than seal the channel.

## Handling and rewards

The existing steering, surge, and brace controls work on keyboard, touch, and
standard gamepads. Rapids add forward acceleration and lateral currents.
Crosswinds add a force that a brace reduces. Whirlpools pull nearby boats toward
their core; bracing helps escape that pull.

Stability falls when paddling outside the clean channel and when surging in rough
water. Bracing restores stability and reduces the external forces. Reaching zero
stability causes a hydraulic hit. Recovery water restores stability naturally.
Wave contact without a brace costs hull condition and stability; a held brace
protects the boat. Initiating a brace 0.025–0.65 seconds before wave contact earns
120 points times the multiplier; an already-held brace earns 35 times the
multiplier. Each wave can resolve only once.

A completed rapid grants points and stamina. A clean descent requires no new
hull hits in the reach and a minimum stability of 35. The expedition HUD also
tracks three session challenges: five perfect gates, three clean rapids, and two
perfect braces. Those challenges are presentation achievements derived from
actual simulation counters; they do not invent score or persistent records.

Free paddle keeps its existing immunity to hull damage. It shares the same
courses, current, weather, and visible hazards, while competitive recording stays
disabled. Trials suppress session challenges and use their own medal records.

## Weather

`src/game/weather.js` is a pure seeded model. Fronts begin after 180 m and then
last 360 m, with an 80 m transition. All courses experience sunshine, rain,
crosswind, mist, and thunderstorms; the seed changes the middle-front order and
gust phase. The first thunderstorm occupies 1,260–1,620 m. The forecast reports
the next condition and distance to its front.

Front position follows river distance. Gusts and lightning use simulation time,
so pause freezes them and replaying a route reproduces the conditions. Weather
never spawns unavoidable lightning damage. Visibility remains bounded to keep
nearby hazards readable. Graphics quality changes particle counts and rendering
cost, never weather physics or hazard placement.

The renderer adds pooled rain streaks and water impact rings, storm cloud and
light response, increased aerial haze, hazard-specific water surfaces, and rapid
spray. The existing camera-motion preference suppresses lightning flashes and
additional camera shake. The procedural audio graph adds rain, wind, rapid roar,
thunder, and distinct warning/brace/clear cues. Sound still requires the existing
player gesture and obeys mute and volume settings.

## Course and save compatibility

`Simulation` defaults to `ruleset: 'whitewater'`. `ruleset: 'classic'` preserves
the original ER1 object generation and physics. Reset retains the active ruleset.
The first three trial IDs always select classic; the three new IDs end in `-er2`
and always select wildwater. Medal evaluation rejects an explicit ruleset mismatch.

- `ER2-XXXXXXXX` is the default code for new and daily courses.
- `ER1-XXXXXXXX` still loads and shares the corresponding classic course.
- Route previews, retries, recent-course selection, and copied links retain the
  selected contract.
- ER2 global records, course records, and ghosts have separate storage keys.
  Existing ER1 entries are never deleted or reinterpreted as ER2 runs.
- The field journal and preferences remain shared. Classic trial medals and the
  classic time-trial ghost retain their existing storage keys.

Personal ghosts remain sampled actual trajectories, not resimulations. The
simulation keeps speed below the existing 45 m/s trace validation ceiling.

## Module boundaries

| Module | Responsibility |
| --- | --- |
| `src/game/whitewater.js` | Rapid catalog, line geometry, intensity envelope, hazard extents |
| `src/game/weather.js` | Seeded fronts, forecasts, gusts, atmospheric lightning |
| `src/game/simulation.js` | Authoritative placement, collision, forces, stability, score, events |
| `src/render/rapid-water.js` | Streamed rapid surfaces, readable tongues, class signs, hull response |
| `src/render/weather-effects.js` | Bounded rain and water impact pools |
| `src/render/hazard-surfaces.js` | Standing-wave and whirlpool surface details |
| `src/ui/river-conditions.js` | Conditions, rapid instruments, objectives, announcements, results |
| `src/game/audio.js` | Procedural rain, wind, whitewater, thunder, and feedback sounds |

No external asset service, new runtime package, backend, or account is required.
Generated assets and simulation streams remain bounded. Geometry/material
resources retire when their reaches leave the active window, and reset removes
state belonging to the preceding route.

## Verification

Run the normal rules and production checks:

```sh
npm ci
npm test
npm run build
```

Focused tests cover determinism across frame rates, thousands of generated
obstacles and their movement envelopes, navigable channel and bank margins,
brace timing, wave protection, whirlpool resistance, weather transitions,
streaming bounds, pause/reset, original-course fingerprints, exact classic
physics outcomes, and ER1/ER2 record and ghost isolation. A steering/brace driver
also completes the new trial courses using the actual simulation rules. This
establishes feasibility, not a substitute for human difficulty tuning.

The Wildwater review workflow runs real Chromium/WebGL captures for sunshine,
rain, fog, storms, Class V water, low graphics quality, and mobile HUD layouts:

```sh
node scripts/wildwater-review.mjs
```

It requires an installed Chrome/Chromium (or `CHROME_BIN`), fails on browser or
shader errors, and writes screenshots and diagnostics to `wildwater-review-output/`.
The review page is also directly available during development at
`/tools/wildwater-review.html` and does not change the player's saves.
