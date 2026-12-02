# Technical guide

Endless Rapids is a static browser game. Three.js renders the world; Vite bundles application modules and local fonts; the game simulation runs independently of the DOM and GPU. There is no backend, multiplayer service, analytics service, remote asset CDN, or account requirement.

## Runtime structure

| Area | Responsibility |
| --- | --- |
| `src/main.js` | Application state, input, frame loop, pause/resume, settings, and integration |
| `src/game/simulation.js` | Movement, resource use, streamed course, collisions, scoring, and run events |
| `src/game/river.js` | Shared river centerline and half-width, deterministic random source, interpolation, and biomes |
| `src/game/persistence.js` | Versioned settings and personal records, validation, and storage fallback |
| `src/game/audio.js` | Gesture-started procedural ambience and event sounds |
| `src/render/renderer.js` | Scene, light, camera, postprocessing, rendering quality, and subsystem coordination |
| `src/render/world.js` | Streamed micro-voxel banks and forests, smooth terrain, and mountain backdrop |
| `src/render/water.js` | Channel ribbon, depth-dependent refraction, owned HDR reflection, foam, obstacle wakes, and current-advected kayak wake |
| `src/render/water-field.js` | Shared CPU/GPU wave field, intersecting hydraulic tongues, and analytic channel depth |
| `src/render/water-textures.js` | Deterministic, seamless gravel, ripple, and cellular foam textures |
| `src/render/kayak.js` | Detailed kayak, paddler, rigging, paddle, and their animation |
| `src/render/props.js` | Rendered obstacles, gates, and pickups |
| `src/render/particles.js` | Spray, wake particles, and event bursts |
| `src/render/atmosphere.js` | Procedural sky, generated cloud field, mist, and distant birds |
| `src/ui/interface.js`, `src/ui/style.css` | Menus, HUD, dialogs, results, event feedback, and touch controls |

## Coordinate system and time

The river advances along **+Z**. **X** spans the river and **Y** is height, with the nominal water surface at zero. Distances use metres and speeds use metres per second. `riverCenter(z)` and `riverWidth(z)` are shared by the simulation and world; the latter returns a **half-width**.

The simulation divides a rendered frame into substeps no larger than 1/120 second. It accepts at most 0.25 seconds at once, preventing a restored or stalled tab from teleporting the craft through an obstacle. Invalid frame durations do nothing. Pause is handled by the application withholding simulation steps.

`step(dt, { steer, boost, brake })` updates the same public `state` object. Steering is normalized to −1…1. Lateral inertia and speed use exponential damping. Current carries the boat through river bends, while player steering changes its lateral position. Bracing reduces speed and increases stamina recovery; surge trades stamina for speed. Exhaustion requires releasing the surge input before another activation.

## Course generation and fairness

The course is divided into 110-metre sectors. A deterministic random stream derived from the run seed and sector index places a gate at each sector end, obstacles at intermediate rows, and occasional energy pickups.

Successive gate positions define an interpolated safe line. Hazard generation excludes a corridor extending at least 2.35 metres beyond each obstacle's lateral extent around that line. It also enforces bank clearance and spacing between obstacles in a row. Thus difficulty increases through speed and obstacle density without generating a wall across the river.

The initial section has fewer obstacle rows. The generator adds sectors ahead of the player and removes objects more than 25 metres behind. Public objects remain no more than 420 metres ahead; course memory does not grow with run length. Each has a stable ID so render meshes can be synchronized and removed predictably.

Rocks use circular collision bounds. Driftwood uses a rotated capsule covering the full log, rather than a point at its center. Small simulation substeps limit tunneling, and temporary invulnerability prevents overlapping obstacles from draining the entire hull in one collision. Bank contact has a separate repeat cooldown. Free paddle retains movement and physical feedback while suppressing hull damage.

## Scoring and events

Distance produces a small continuous score. A gate crossing adds 150 points, or 200 for a centered pass, multiplied by the current clean-gate multiplier. Every three linked gates increases the multiplier up to 5×. Missing a gate or taking damage breaks the chain. Gates restore a little hull and stamina; pickups restore resources and award points. A clean close pass earns a near-miss award once per hazard.

`consumeEvents()` drains transient events for the UI, audio, and renderer. Events include `gate`, `gate-missed`, `hit`, `near-miss`, `pickup`, `boost`, `biome`, and `gameover`. Keeping presentation reactions outside the simulation makes scoring testable without a canvas or browser.

Competitive records use expedition results. A free-paddle session increases the outing count but does not replace expedition distance, score, or gate records.

## Rendering approach

The visual direction combines natural water and atmospheric light with fine, stepped voxel surfaces. Terrain and foliage use instanced geometry to share mesh data across many visible details. World chunks stream around the current river position. A continuous coarse valley extends the banks and inexpensive instanced forest to 1.44 km, with deterministic world-anchored near and far mountain regions. Shared bank cross-sections and normals keep the detailed/coarse boundary connected.

The river follows its curved channel with a density-graded mesh. The shared CPU/GPU wave field combines traveling waves and two meandering hydraulic tongues, so the kayak and spray follow the same displaced surface. A locally generated ripple/foam texture and a gravel texture support depth-dependent refraction through an analytic riverbed; absorption progressively hides the gravel in the deep channel. An owned, aspect-correct planar reflection target uses HDR where supported, Schlick Fresnel and GGX sun glints, with a sky fallback at low quality. Multiscale advection, broken wave caps, bank and obstacle foam, and a bounded current-advected kayak trajectory produce the wake. A separate small generated cloud texture supplies the slowly drifting sky. Warm directional light, hemisphere fill, soft shadows, shared linear-HDR analytical aerial perspective, filmic tone mapping, and restrained bloom unify the scene. Height-dependent scattering integrates valley moisture and aerial haze along the view ray, with a shared sky/reflection palette and a preserved near field. Mirrored camera rays begin at their water intersection. Far water smoothly reduces displacement, foam and high-frequency shading before extending as an inexpensive surface to the valley horizon.

Graphics presets adjust resolution, water tessellation, reflection target resolution or availability, and scenery cost. The renderer also lowers internal resolution after sustained slow frames. This is a cost-control mechanism, not a guaranteed frame-rate target: GPU capability, browser driver, display resolution, and thermal throttling still matter. The low preset disables shadow, bloom, and live planar reflection passes while retaining the animated river surface, foam, spray, and game behavior. Only nearby terrain chunks cast shadows. The paused scene is redrawn only when its view or graphics settings change.

## Audio

`RiverAudio.start()` is called after a user gesture. It creates filtered noise loops for water and wind, a quiet harmonic ambient bed, paddle splashes, and short procedural event sounds. Audio nodes use smooth gain envelopes to avoid clicks. One-shot sources disconnect after completion; `dispose()` stops active sources and closes the context.

The game safely continues when Web Audio is missing or context creation/resumption fails. Volume and mute are independent, allowing mute to preserve the selected level.

## Persistence

Storage keys are `endless-rapids.settings.v1` and `endless-rapids.records.v1`. Each stores a JSON envelope with `version: 1` and `value`.

Only recognized fields survive validation. Numbers must be finite and are bounded; counters are integerized. Unsupported schema versions fall back safely. A storage access denial or quota failure cannot stop play. Unsaved data stays in memory for the current session, including the case where reads succeed but writes fail. Browser records are local conveniences, not authenticated leaderboard entries.

## Building and deployment

Use the committed lockfile with `npm ci`. `npm run build` emits static files to `dist/`; relative Vite asset URLs support GitHub Pages project paths. Runtime assets are bundled into the build. Pages must be enabled for GitHub Actions in repository settings, then the deployment workflow can publish the build after its checks.

## Verification and future changes

`npm test` uses Node's built-in runner. The tests check deterministic generation, navigable obstacle placement over many river sections, bounded streaming, render-step consistency, sprint recovery, gate scoring, invulnerability, full-length log collisions, near misses, pickups, terminal game-over behavior, biome events, and safe audio fallback. Persistence checks cover corrupted storage, schema mismatch, field validation, independent records, free-paddle behavior, denied access, and quota failures.

Browser playtesting remains necessary for shader compilation, real GPU appearance, sound, control feel, responsive layout, and deployment paths. Unit tests cannot establish those properties.

When adding a new obstacle, implement its collision and bounds in the simulation first, keep its rendered extent consistent with those bounds, and preserve the generated safe corridor. When adding settings or records, update validation and schema handling together. When adding graphics effects, test both the reflection pass and the main camera: high and balanced water render the scene again and can amplify an otherwise modest effect's cost. For visual review, run the Vite development server and open `/tools/water-review.html`; its five views exercise deep water, rapids, gravel shelves, balanced and low. `node scripts/forest-review.mjs --water` captures those views through the real game renderer using headless Chrome. Screenshot checks and renderer submission statistics are not hardware frame-rate benchmarks.

### Atmospheric horizon review

Open `/tools/horizon-review.html` in the Vite dev server. Views cover all three biomes, high/balanced/low, linear view-depth (normalized to 1,440 m), atmospheric transmittance and a no-haze comparison; `?view=alpine&motion=1` traverses the streamed world. Debug values pass through display tone mapping and are visual aids rather than raw buffer readbacks. `node scripts/forest-review.mjs --horizon` captures these views in Chrome. Art coefficients in `src/render/aerial-perspective.js` are initial tuning targets; compare screenshots before merging, including water reflections and chunk motion.
