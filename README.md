# Endless Rapids

**A cinematic whitewater expedition, built for the browser.**

Reflective turquoise water, finely sculpted voxel riverbanks, mountain forests, drifting mist, and an orange expedition kayak. Read the current, find your line, and keep going.

![Endless Rapids live title scene: reflective alpine water, fine voxel banks, mountain forest, and an expedition kayak](docs/images/endless-rapids.jpg)

## Wildwater — the 2.0 expansion

The river now fights back. Six seeded rapid patterns bring **Class II–V whitewater**, stronger currents, unstable water outside the clean line, moving timber, and changing mountain weather to every new expedition.

- **Six distinct reaches:** Glacier Staircase, Serpent Run, The Rock Garden, Needle Chute, Devil’s Cauldron, and Deadwood Gauntlet. Rapids start around 130 m; four of every five later sectors contain whitewater, with recovery reaches between them.
- **New hazards:** tangled strainers, sweepers that move across their own part of the river, pulling whirlpools, and breaking standing waves join the existing rocks and driftwood.
- **Read and react:** scout the class signs and downstream HUD, follow the clean channel, manage stability, and brace with **S / Down**, **LT / L2**, or the touch brace button. A brace started within 0.65 seconds before a wave impact earns a perfect-brace bonus; holding it remains protective. Surging through rough water costs stability.
- **Live weather:** sunshine, mountain rain, canyon crosswinds, river mist, and thunderstorms transition along the course. Wind changes handling; fog changes sight distance. Rain, cloud cover, light, splash, and procedural sound respond together. Forecasts provide advance notice. Lightning is atmospheric and never deals surprise damage.
- **More to master:** rapid clears and clean descents earn points and stamina; three expedition challenges reward five perfect gates, three clean rapids, and two timed braces. Three new trials extend the medal ladder into storms and Class V water.

The first reaches teach the controls before the grades rise: Class III after 440 m, IV after 1.1 km, and V after 2.2 km. Every generated hazard layout reserves a navigable channel, including the full movement envelope of sweepers. All graphics presets retain the same gameplay hazards and warnings.

New courses use **ER2**. Existing **ER1** links still recreate classic courses with the original physics, records, and ghosts. The original three trials keep their rules and medals. See [Wildwater design and verification](docs/WILDWATER.md) for the course contract and implementation details.

## Play

**[Launch Endless Rapids](https://dovvnloading.github.io/Endless-Rapids/)**

Choose **Expedition** for an endless score chase, or **Free paddle** to explore without hull damage. The current carries you forward automatically. No account or installation is required.

| Action | Keyboard / pointer |
| --- | --- |
| Steer | **A / D** or **Left / Right**; drag across the river on touchscreens |
| Surge | Hold **Space** or **Shift**; release to recover stamina |
| Brace / slow down | Hold **S** or **Down** |
| Pause / resume | **Esc** or **P** |
| Open field journal / pause | **J**, or the book icon |
| River photography | **C**, or the camera icon while paddling |
| Toggle sound | **M** |
| Daylight / moonlit night | **N**, or Settings → Time of day |
| Paddler headlamp (night) | **L**, the HUD lamp button, or Settings → Paddler headlamp |
| Fullscreen | **F** |

Touch controls provide steering, surge, and bracing. The in-game field guide explains the route markers and controls.

### Controller play

Connect a standard-mapped gamepad (such as an Xbox or DualShock/DualSense controller) and press a button after releasing the controls. Some browsers require a click or tap before exposing the controller or enabling sound.

| Action | Controller |
| --- | --- |
| Steer | Left stick or D-pad left / right |
| Surge | RT / R2 or bottom face button (A / Cross) |
| Brace | LT / L2 or left face button (X / Square) |
| Pause / resume | Menu / Options or right face button (B / Circle) |
| Field journal | Top face button (Y / Triangle) |
| Photography | LB / L1; right stick to aim, A / Cross to capture, B / Circle to return |
| Menus | D-pad to move focus, A / Cross to select, B / Circle to close dialogs |
| Settings | D-pad up / down to move focus, left / right to change a selected option |

Steering has a small drift dead zone and a progressive response for fine lines. Keyboard and touch steering still work while a controller is active. A disconnected active controller pauses an outing; reconnect and release the controls before resuming. Gamepad support depends on the browser's standard mapping; unrecognized devices are ignored safely. Fullscreen and audio may still require a native browser gesture.

### Moonlit expeditions

Choose **Settings → Time of day → Moonlit night**, or press **N** in basecamp,
during a descent, while paused, or in photography mode. The choice is saved
on this device. Night is a rendering preference, not a new ruleset: route
seeds, trial timing, hazards, weather, ghosts and score records are unchanged.

A cratered moon and a stable star field sit behind moving weather layers.
Moonlit haze, cool forest silhouettes, silver wave caps and reflected moonlight
share the same lighting; gate poles remain bright. Warm cabin windows, glowing
embers and weather-sensitive bank fireflies add detail. Cinematic and Balanced
show the bounded firefly pool; Performance omits it but keeps moon, sky,
water highlights and readable route markers. Disabling camera motion keeps
the insects still and disables lightning flashes. Photography captures the
selected time of day with the usual exposure and bloom controls.

The paddler's helmet lamp casts a broad steering-linked light onto rocks,
logs, spray and the water; the hull also carries a small rear position light.
Toggle the headlamp with **L**, the HUD button, or the photography viewfinder.
The preference persists independently of time of day. In mist and rain the lamp also illuminates the
air along the view ray, clipped to the first visible surface. Each graphics
preset has a bounded scattering sample count; clear air has no artificial
shaft. Portrait night controls use a two-column action dock to preserve the
score readout. Flowing foam has finer, interrupted bubble films and broader
aeration pockets; direct moon glints recede under thick cloud cover. Warm local lights follow
nearby cabin lanterns and campfires (one pooled source per bank on Cinematic
and Balanced; Performance retains the headlamp). A soft procedural stereo
insect chorus fades into the soundscape on clear nights and recedes in rain,
storms, rapids and during pause. No external assets or additional gameplay
mechanics are required.

### River photography

Press **C** or tap the camera icon during Expedition or Free paddle. The
river and kayak keep moving at **8% speed** while the viewfinder is open.
Drag to aim, or use WASD, arrow keys or the controller's right stick. Zoom
with the focal-view slider or mouse wheel, and adjust camera height,
exposure and lens glow. The camera stays with the kayak and looks within
the streamed forward valley.

Press **Space**, tap the shutter, or use A / Cross to capture a HUD-free PNG.
The session contact sheet keeps the last eight shots; use **Save PNG** to
keep a photo on your device. Press **C**, **Esc**, the Back to river button
or B / Circle to return to full-speed paddling. Photography is unavailable
during River Trials to keep medal times comparable. Normal Expedition
hazards still apply in slow motion; use Free paddle for a safer photo outing.

### Read the river

- **Green gates:** pass between the poles for points and a small hull repair. A centered pass earns more. Linking gates raises the multiplier, up to 5×.
- **Rocks and driftwood:** contact damages the hull. Clean, close passes earn near-miss points.
- **Energy pickups:** replenish stamina and a little hull condition.
- **Surge:** spend stamina for speed; a fully exhausted surge needs a release before it can fire again.
- **Changing reaches:** Alpine Reach, Granite Gorge, and Amber Wilds cycle as your expedition continues. The current becomes faster with distance.

Personal bests and preferences stay on the current browser. Free paddle counts as an outing and leaves competitive records unchanged. If browser storage is unavailable, the game retains these values for the current session.

### A living river

Look beyond the next gate. Fishermen work the quiet seams, camps tuck into the
trees, a ranger watches the trail, and a weathered cabin overlooks the water.
Deer, river otters, and herons react as you pass. Cairns mark earlier journeys;
oversized tracks may lead to a fleeting encounter with the forest's most elusive
resident.

Ten encounter types fill a **field journal** across both expedition and free
paddle. Sightings are recorded automatically as you approach—keep your safe line
on the river. Press **J** or select the book icon to pause and read your notes.
The journal keeps first/latest observation distances and sighting counts on this
browser, with an in-memory fallback when saving is unavailable. Discoveries do
not change competitive scores or hull condition.

Each run seed reproduces its scenery as well as its course. Encounters use small
bank clearings, biome-weighted variety, and approach reactions. Every graphics
preset retains the same characters and discoveries.

## Route planner

Open **Route planner** from basecamp to paddle the daily route (the same UTC
date everywhere), enter a shared code such as `ER2-00000000`, or preview
the first three sectors. The schematic shows the actual gate, hazard and
energy positions in a straightened river, not a recommended racing line.

Choose Expedition or Free paddle for that course. Both modes generate the
same route; their existing speed, damage and record rules remain unchanged.
The normal **Begin expedition** and **Free paddle** buttons still choose
fresh random courses.

Use **Share this route** from pause or results to copy a link containing only
the course code, not your score or personal records. Opening a shared link
shows the planner; it never launches a run without a player action.
If clipboard permission is denied, the link can be selected and copied
manually. Retry keeps the current seed. Route codes are versioned
(`ER2` identifies the wildwater contract; `ER1` selects the original classic river).
Records and ghosts are kept separately for the two rulesets. Daily routes use ER2 and are
not a separate leaderboard.

The planner also remembers your **32 most recently completed expedition
courses** (including randomized courses). Revisit one from the recent-course
selector and compare independent best distance, score and gate count. Results
recognize strictly improved course records; ties do not set new records.
Free paddle never changes course records, and pauses do not count as outings.
As with global records, an expedition is counted once when it ends, is retried,
returns to basecamp, or leaves the page, provided it travels more than one metre.
Course history is local to this browser, with the existing session-only fallback
if storage is blocked. A course link still contains only its seed.

### Race your ghost

After an Expedition of at least 20 metres, the game saves the actual kayak
path as a personal ghost if it is the longest recorded outing on that course.
Retry the same route to race a translucent blue kayak; the HUD compares
your distance with the recording at the same **simulation time**, so pausing
does not advance it. The ghost never collides, scores, collects pickups or
changes the current. When paths overlap, its model fades to keep the live
kayak readable. Free paddle neither displays nor records ghosts.

The recorder samples at 5 Hz and interpolates between samples. It stores
the first five minutes of a run and the full final distance; longer traces
end with **Trace ended**, not a fabricated finish. Up to four most recently
saved course ghosts are retained locally (with a session fallback if
storage is blocked). Ties and shorter outings do not replace an existing
ghost. Records established before ghost recording cannot be reconstructed.
Disable **Personal ghost** in Settings to hide the rival and its pace HUD;
recording continues locally so you can enable it again. Route links never
include recordings or scores.

### River Trials

Select **Trials** from basecamp for six finite, fixed-seed challenges. The original three retain classic physics; the new three use wildwater:

| Trial | Finish | Bronze | Silver | Gold |
| --- | ---: | --- | --- | --- |
| First Descent | 330 m | Finish | 65% hull | 90% hull |
| Thread the Needle | 550 m | 2 linked gates | 4 linked gates | 5 linked gates |
| Race the Current | 660 m | 60 s | 46 s | 40 s |
| Whitewater School | 880 m | 1 clean rapid | 3 clean rapids | 5 clean rapids |
| Stormline | 1,650 m | Finish | 55% hull | 85% hull |
| The Gauntlet | 2,750 m | 5 clean rapids | 10 clean rapids | 16 clean rapids |

Survive the finish to qualify for a medal. The gate trial uses your longest
unbroken gate streak (a miss or hit resets the current streak). The time
trial compares elapsed simulation time and automatically saves its fastest
completed run as a separate ghost; ordinary expedition ghosts do not replace
it. Each trial uses the Expedition physics, damage, and scoring of its stated ruleset.
A clean rapid requires no hull impacts during the reach and stability kept at 35% or above.
The finish is evaluated at the first simulation substep crossing the marked
finish line. Wrecks count as attempts but never award medals; abandoned runs
do not count. Trial bests and medals do not change endless-mode scores,
course records or expedition ghosts. Field journal discoveries still count.
Progress stays in this browser with the same session fallback.

## Graphics and sound

Open **Settings** for landscape detail, soundscape volume, mute, and camera motion.

| Preset | Best use |
| --- | --- |
| **Cinematic** | The most detailed scenery and highest resolution |
| **Balanced** | A compromise between detail and GPU cost |
| **Performance** | Reduced rendering cost for smaller or slower devices |

The game uses WebGL 2 and works best in a current browser with hardware acceleration enabled. Rendering performance depends on device and display resolution. If movement feels uneven, choose Balanced or Performance. Audio begins only after an interaction; the game remains playable without audio support.

## Run locally

Use Node.js **22.12 or later** and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. The application does not require credentials, an API server, or environment variables.

```sh
npm test          # Gameplay, persistence, and safe audio-fallback checks
npm run build    # Production files in dist/
npm run preview  # Serve the production build locally
```

The runtime assets are bundled locally, including fonts. No third-party runtime asset CDN is required.

## GitHub Pages deployment

The repository's GitHub Actions workflow builds and publishes `dist/` when `main` changes. In repository **Settings → Pages**, choose **GitHub Actions** as the publishing source. The workflow can also be started manually from the Actions tab.

Vite uses relative asset URLs (`base: './'`), so the build works under `/Endless-Rapids/` and other static subdirectories. To host elsewhere, publish the contents of `dist/` using any static HTTPS host.

## Inside the project

- [Design and production plan](docs/DESIGN.md)
- [Living River expansion plan and verification](docs/LIVING_RIVER.md)
- [Technical architecture and extension guide](TECHNICAL.md)
- `src/game/`: deterministic simulation, course generation, soundscape, and persistence.
- `src/render/`: Three.js terrain, reflective water, kayak, atmosphere, props, and particles.
- `src/ui/`: full-screen interface, field guide, HUD, settings, and results.
- `tests/`: focused regression tests using Node's built-in test runner.

## License and credits

This repository retains its original **GNU Affero General Public License v3.0**; see [LICENSE](LICENSE).

Third-party dependencies retain their respective licenses: **Three.js** and **Vite** use the MIT License. **Inter** and **Barlow Condensed**, bundled through Fontsource, use the SIL Open Font License 1.1. License notices for the bundled runtime and fonts ship in [public/licenses/](public/licenses/). The river scenery, craft, water textures, soundscape, and interface are generated or authored within this project.
