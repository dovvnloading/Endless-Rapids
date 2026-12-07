# Technical guide

Endless Rapids is a static browser game. Three.js renders the world; Vite bundles application modules and local fonts; the game simulation runs independently of the DOM and GPU. There is no backend, multiplayer service, analytics service, remote asset CDN, or account requirement.

## Runtime structure

| Area | Responsibility |
| --- | --- |
| `src/main.js` | Application state, input, frame loop, pause/resume, settings, and integration |
| `src/game/simulation.js` | Movement, resource use, streamed course, collisions, scoring, and run events |
| `src/game/encounters.js` | Deterministic river-life catalog, scene placement, reactions, streaming and sighting events |
| `src/game/river.js` | Shared river centerline and half-width, deterministic random source, interpolation, and biomes |
| `src/game/persistence.js` | Versioned settings and personal records, validation, and storage fallback |
| `src/game/audio.js` | Gesture-started procedural ambience and event sounds |
| `src/render/renderer.js` | Scene, light, camera, postprocessing, rendering quality, and subsystem coordination |
| `src/render/world.js` | Streamed micro-voxel banks and forests, smooth terrain, and mountain backdrop |
| `src/render/water.js` | Channel ribbon, depth-dependent refraction, owned HDR reflection, foam, obstacle wakes, and current-advected kayak wake |
| `src/render/water-field.js` | Shared CPU/GPU wave field, intersecting hydraulic tongues, and analytic channel depth |
| `src/render/water-textures.js` | Deterministic, seamless gravel, ripple, and cellular foam textures |
| `src/render/hydraulics-texture.js` | Shared, periodic, seeded hydraulic jump height, slopes, and breakup masks baked into an RGBA atlas |
| `src/render/whitewater-crests.js` | Instanced, torn three-dimensional breaking foam lips and splash source locations |
| `src/render/foam-ribbons.js` | Flow-following shoreline foam ribbons and paired obstacle recirculation trails |
| `src/render/kayak.js` | Detailed kayak, paddler, rigging, paddle, and their animation |
| `src/render/props.js` | Rendered obstacles, gates, and pickups |
| `src/render/river-life.js` | Bank inhabitants, wildlife, landmarks, folklore scenes and procedural animation |
| `src/render/particles.js` | Spray, wake particles, and event bursts |
| `src/render/atmosphere.js` | Procedural sky, generated cloud field, mist, and distant birds |
| `src/ui/interface.js`, `src/ui/style.css` | Menus, HUD, dialogs, results, event feedback, and touch controls |

## Coordinate system and time

The river advances along **+Z**. **X** spans the river and **Y** is height, with the nominal water surface at zero. Distances use metres and speeds use metres per second. `riverCenter(z)` and `riverWidth(z)` are shared by the simulation and world; the latter returns a **half-width**.

The simulation divides a rendered frame into substeps no larger than 1/120 second. It accepts at most 0.25 seconds at once, preventing a restored or stalled tab from teleporting the craft through an obstacle. Invalid frame durations do nothing. Pause is handled by the application withholding simulation steps.

`step(dt, { steer, boost, brake })` updates the same public `state` object. Steering is normalized to −1…1. Lateral inertia and speed use exponential damping. Current carries the boat through river bends, while player steering changes its lateral position. Bracing reduces speed and increases stamina recovery; surge trades stamina for speed. Exhaustion requires releasing the surge input before another activation.

## Controller input

`src/game/controller.js` is a DOM-independent standard Gamepad API adapter. The
application polls visible, focused frames (including menus and pause), combines
screen-relative analog or D-pad steering with the existing keyboard/touch
controls, and forwards the same simulation input contract. Explicit keyboard or
pointer steering wins over analog steering; brace retains its existing priority
over surge. Triggers use a half-press threshold, steering removes an 18% dead
zone and progressively scales the remainder.

The first controller to deliver deliberate input after a neutral sample owns the
session. Other devices cannot silently take over. A missing or replaced owner
produces a one-frame disconnect signal and pauses a playing outing. Screen and
focus transitions discard held inputs until a neutral sample, retaining device
ownership. Menu actions are rising-edge driven; a held button cannot confirm
twice, and the launch/resume frame does not advance gameplay. The UI retains
native focus and uses its existing action handlers and settings events. Only
standard-mapped devices are accepted; blocked or absent APIs fall back to the
keyboard and pointer.

## Course generation and fairness

The course is divided into 110-metre sectors. A deterministic random stream derived from the run seed and sector index places a gate at each sector end, obstacles at intermediate rows, and occasional energy pickups.

Successive gate positions define an interpolated safe line. Hazard generation excludes a corridor extending at least 2.35 metres beyond each obstacle's lateral extent around that line. It also enforces bank clearance and spacing between obstacles in a row. Thus difficulty increases through speed and obstacle density without generating a wall across the river.

The initial section has fewer obstacle rows. The generator adds sectors ahead of the player and removes objects more than 25 metres behind. Public objects remain no more than 420 metres ahead; course memory does not grow with run length. Each has a stable ID so render meshes can be synchronized and removed predictably.

Rocks use circular collision bounds. Driftwood uses a rotated capsule covering the full log, rather than a point at its center. Small simulation substeps limit tunneling, and temporary invulnerability prevents overlapping obstacles from draining the entire hull in one collision. Bank contact has a separate repeat cooldown. Free paddle retains movement and physical feedback while suppressing hull damage.

## Scoring and events

Distance produces a small continuous score. A gate crossing adds 150 points, or 200 for a centered pass, multiplied by the current clean-gate multiplier. Every three linked gates increases the multiplier up to 5×. Missing a gate or taking damage breaks the chain. Gates restore a little hull and stamina; pickups restore resources and award points. A clean close pass earns a near-miss award once per hazard.

`consumeEvents()` drains transient events for the UI, audio, and renderer. Events include `gate`, `gate-missed`, `hit`, `near-miss`, `pickup`, `boost`, `biome`, and `gameover`. Keeping presentation reactions outside the simulation makes scoring testable without a canvas or browser.

Competitive records use expedition results. A free-paddle session increases the outing count but does not replace expedition distance, score, or gate records.

## Living River encounters

`RiverEncounters` runs alongside the simulation and never modifies it. Its
independent seeded stream places one scene in each 180-metre sector. A weighted
shuffle favors the local biome while retaining all eight ordinary scene types
in a 1.8 km chapter. The opening scene is an angler at 70–94 metres. Each chapter
includes a Bigfoot opportunity and oversized tracks one sector earlier on the
same bank; the first opportunity is approximately 1.34–1.54 km downstream.

`update(state, dt, { discover })` streams at most three visible sites and four
cached sector candidates. It exposes `sites`, `count`, `counts`, and
`consumeEvents()`. A `sighting` event includes a catalog kind, stable site ID,
position, bank, and observation distance. Observation starts 60 metres ahead and
ends eight metres behind. Reactions advance monotonically with approach, from
90 metres ahead through 20 metres behind. A bounded event queue and a retirement
frontier prevent endless growth and duplicate observations after a debug rewind.
Resetting to the same seed reproduces the outing.

The title scene uses a separate director with discovery disabled. The application
updates the active director only while playing; pause and results freeze scenery.
Sightings save immediately to the journal and update the outing count before any
end-of-run summary. There are no score rewards, collision bodies, or bank-approach
requirements. Audio cues use the screen-relative bank for optional stereo panning.

`RiverWorld.setEncounters()` makes small clearings around active scenes. Shared
`shoreline()` and `landHeight()` functions ground models in the rendered terrain.
Only affected terrain chunks are rebuilt when a scene enters or leaves; animation
does not rebuild terrain. Cleared rocks still consume their original random
values, preserving the rest of the seeded landscape. Every graphics preset keeps
the same scene locations and core characters.

Open `/tools/living-river-review.html` from the development server to inspect each
encounter, its reaction stages, both scene and kayak cameras, and each graphics
preset. `node scripts/living-river-review.mjs` captures real WebGL views and runs
journal interaction checks with Chrome. The Living River CI workflow uploads
screenshots for review; software-renderer screenshots are not device FPS benchmarks.

## Rendering approach

The visual direction combines natural water and atmospheric light with fine, stepped voxel surfaces. Terrain and foliage use instanced geometry to share mesh data across many visible details. World chunks stream around the current river position. A continuous coarse valley extends the banks and inexpensive instanced forest to 1.44 km, with deterministic world-anchored near and far mountain regions. Summits blend into a single continuous height field on each valley side, with disjoint streamed tiles and matching edge positions, normals and colors rather than intersecting mountain meshes. Shared bank cross-sections and normals keep the detailed/coarse boundary connected.

The river follows its curved channel with a density-graded mesh. A shared baked hydraulic atlas supplies spatially localized pressure-jump packets so standing breakers are no longer long repeating cosine bands; the CPU kayak height field and GPU displaced mesh sample the same quantized data. Four water contact samples give the kayak damped heave, pitch and roll. Breaking lips are additional deterministic, flowing three-dimensional foam geometry, drawn outside planar reflections, and their localized locations seed splash particles. A separate instanced ribbon layer follows each curved bank and the downstream lees of rocks; the base shader adds short-lived spiral eddies and broken swash pockets. Soft spray haze lifts selectively from steep breakers, rather than appearing everywhere. The shared CPU/GPU wave field combines traveling waves and two meandering hydraulic tongues, so the kayak and spray follow the same displaced surface. A locally generated ripple/foam texture and a gravel texture support depth-dependent refraction through an analytic riverbed; absorption progressively hides the gravel in the deep channel. An owned, aspect-correct planar reflection target uses HDR where supported, Schlick Fresnel and GGX sun glints, with a sky fallback at low quality. On high/balanced presets its world-projected reflection is cached for two/three frames and refreshed immediately after large camera movement, rotation, or a new run. Multiscale advection, broken wave caps, bank and obstacle foam, and a bounded current-advected kayak trajectory produce the wake. A separate small generated cloud texture supplies the slowly drifting sky. Warm directional light, hemisphere fill, soft shadows, shared linear-HDR analytical aerial perspective, filmic tone mapping, and restrained bloom unify the scene. Height-dependent scattering integrates valley moisture and aerial haze along the view ray, with a shared sky/reflection palette and preserved near field. Mirrored camera rays begin at their water intersection. Far water smoothly reduces displacement, foam and high-frequency shading before extending to the valley horizon.

Graphics presets adjust resolution, water tessellation, reflection target resolution or availability, and scenery cost. The renderer also lowers internal resolution after sustained slow frames. This is a cost-control mechanism, not a guaranteed frame-rate target: GPU capability, browser driver, display resolution, and thermal throttling still matter. The low preset disables shadow, bloom, and live planar reflection passes while retaining the animated river surface, foam, spray, and game behavior. Only nearby terrain chunks cast shadows. The paused scene is redrawn only when its view or graphics settings change.

## Audio

`RiverAudio.start()` is called after a user gesture. It creates filtered noise loops for water and wind, a quiet harmonic ambient bed, paddle splashes, and short procedural event sounds. Audio nodes use smooth gain envelopes to avoid clicks. One-shot sources disconnect after completion; `dispose()` stops active sources and closes the context.

The game safely continues when Web Audio is missing or context creation/resumption fails. Volume and mute are independent, allowing mute to preserve the selected level.

## Persistence

Storage keys are `endless-rapids.settings.v1`, `endless-rapids.records.v1`, and
`endless-rapids.journal.v1`. Each stores a JSON envelope with `version: 1` and `value`.
The journal stores catalog kinds with bounded counts and first/latest observation
distances; it derives the total and discovered-entry count. Arbitrary saved text
and unknown kinds are discarded. Journal persistence is separate from scores and
is available in both game modes. Returned nested journal entries do not share
mutable data with the fallback cache.

The ER1 route features add independent `route-records.er1.v1`, `ghosts.er1.v1`,
`trials.er1.v1`, and `trial-ghost.er1.v1` keys with the same `endless-rapids.` prefix
and envelope. `routes.js` canonicalizes unsigned 32-bit course codes, computes the
UTC daily seed, and previews real generated objects. Route records retain the 32
most recently completed Expedition courses; ghost storage retains four recordings
of at most 1,501 integer pose samples each. `ghost.js` validates and interpolates
poses in simulation time; the renderer owns a visual-only `GhostKayak`.
`trials.js` defines three immutable fixed-seed courses, calculates medal thresholds,
and evaluates terminal states. `Simulation.step` accepts an optional finish distance
and stops at the first crossing substep. Trial records and the fastest time-trial
ghost are separate from all endless-mode competitive records. The `TrialFinish`
landmark does not change the simulation or collide with the player. The UI owns
course selection, trial progress, and medal presentation; main owns once-only
outing finalization and mode transitions. A paused or abandoned trial never earns
a medal. ER1 course codes and trial IDs are stable contracts: incompatible changes
require new versioned identifiers, not silent reuse.

Only recognized fields survive validation. Numbers must be finite and are bounded; counters are integerized. Unsupported schema versions fall back safely. A storage access denial or quota failure cannot stop play. Unsaved data stays in memory for the current session, including the case where reads succeed but writes fail. Browser records are local conveniences, not authenticated leaderboard entries.

## Building and deployment

Use the committed lockfile with `npm ci`. `npm run build` emits static files to `dist/`; relative Vite asset URLs support GitHub Pages project paths. Runtime assets are bundled into the build. Pages must be enabled for GitHub Actions in repository settings, then the deployment workflow can publish the build after its checks.

## Verification and future changes

`npm test` uses Node's built-in runner. The tests check deterministic generation, navigable obstacle placement over many river sections, bounded streaming, render-step consistency, sprint recovery, gate scoring, invulnerability, full-length log collisions, near misses, pickups, terminal game-over behavior, biome events, and safe audio fallback. Persistence checks cover corrupted storage, schema mismatch, field validation, independent records, free-paddle behavior, denied access, and quota failures.

The real Chrome/WebGL review (`node scripts/living-river-review.mjs --routes-only`
or `--trials-only`) exercises course import, ghost playback, finite trial finishes,
medal persistence, true document reload, and replay after reload. The default
review exercises wildlife, journal and controller integration. All three modes
capture screenshots and JSON diagnostics as CI artifacts.

Browser playtesting remains necessary for shader compilation, real GPU appearance, sound, control feel, responsive layout, and deployment paths. Unit tests cannot establish those properties.

When adding a new obstacle, implement its collision and bounds in the simulation first, keep its rendered extent consistent with those bounds, and preserve the generated safe corridor. When adding settings or records, update validation and schema handling together. When adding graphics effects, test both the reflection pass and the main camera: high and balanced water render the scene again and can amplify an otherwise modest effect's cost. For visual review, run the Vite development server and open `/tools/water-review.html`; its nine views exercise deep water, rapids, close-up breakers, gravel shelves, bank swash, rock lees, curved wakes, balanced and low. `node scripts/forest-review.mjs --water` captures those views through the real game renderer using headless Chrome. Screenshot checks and renderer submission statistics are not hardware frame-rate benchmarks.

### Atmospheric horizon review

Open `/tools/horizon-review.html` in the Vite dev server. Views cover all three biomes, high/balanced/low, linear view-depth (normalized to 1,440 m), atmospheric transmittance and a no-haze comparison; `?view=alpine&motion=1` traverses the streamed world. Depth and transmittance disable filmic tone mapping and bloom; display color conversion and transparent overlays mean these remain visual aids rather than raw buffer readbacks. The deterministic `?view=motion` checkpoint crosses multiple chunk boundaries and validates terrain coverage and anchored mountain geometry. `node scripts/forest-review.mjs --horizon` captures these views in Chrome. Art coefficients in `src/render/aerial-perspective.js` are initial tuning targets; compare screenshots before merging, including water reflections and chunk motion.


### River photography

Photo mode is an orthogonal active-game state, never a pause or a separate
simulation. It advances the same simulation, encounters, ghost recording and
scene animation at 0.08x, with real-time camera aim and neutral paddle input.
Camera position follows the kayak; pan, pitch, FOV and camera height are
bounded to the streamed forward valley. Trials explicitly disallow entry.
Pause, result, menu, controller loss and background transitions exit the mode.

The photo-only HDR ShaderPass runs before UnrealBloomPass and OutputPass.
The projected sun and un-bloomed HDR highlight samples gate the lens ghosts,
warm halo and anamorphic streak. This is an approximate screen-space
occlusion test, not physical lens tracing. Stronger bloom, adjustable
exposure and a modest vignette are isolated from gameplay and planar
reflections. Exiting restores ordinary exposure, bloom and chase framing.
Photo capture renders directly to the WebGL canvas and immediately reads it
as a PNG blob (no permanently preserved drawing buffer or DOM overlay).
Eight bounded session object URLs are retained; older photos are revoked.
Save PNG downloads to the device; the gallery is not a persistent database.

`node scripts/living-river-review.mjs --photo-only` exercises the real
viewfinder, continued movement, aiming, PNG readback and gallery, mobile
layout, restoring normal speed, pause and trial lockout in Chrome. CI
publishes the exported photos alongside UI screenshots.

## Ground-surface art pass

The existing glacial terrain and established bank-boulder locations are preserved. The ground material now combines the biome's broad vertex palette with a shared 256×256, four-channel procedural texture (linear relief, mineral aggregate, organic cover, micro flecks). World-space UVs, analytic bank offsets and matching vertex rows make the material continuous through chunk and horizon LOD seams; a 48m palette blend avoids a hard ground-colour change at biome boundaries. The near wet margin is darker and smoother, while elevated forest soil carries warm organic litter and subdued moss. Standard PBR bump mapping is enabled on high/balanced and disabled on low; the albedo and roughness layering remains on all tiers.

Six instanced, shared ground assets add sculpted cobble clusters, low moss/leaf rosettes, fallen needles and leaves, broken driftwood and tiny wildflowers. Legacy wet gravel uses sculpted angular pebbles rather than boxes. Placement uses independent deterministic seeds and the actual triangulated bank surface. A fixed random rank controls density (high 100%, balanced 65%, low 30% before distance thinning); the nearest chunks retain the most detail and fine scatter is culled by the fifth forward chunk. These are render-only objects, with no collision or simulation changes. Encounter clearings remove candidates without redistributing others. No new shadow-casting batches or external art downloads; materials, textures and shared geometries are disposed with the world.

Review: run `npm test` and `npm run build`. With Vite running, open `/tools/ground-review.html` for actual kayak and ground-level cameras across the biomes, quality tiers and a transition. With Chrome installed, `node scripts/forest-review.mjs --ground` captures PNGs to `ground-review-output/` and checks shader errors, active scatter and the per-chunk triangle budget. Hardware frame-rate and subjective visual approval still require an actual device playtest.


### Ground-surface refinement

Visual review identified repeated relief on organic soil and oversized column-shaped boulders. The second pass replaces the bank-only voxel columns with four deterministic closed fractured-stone shells (252 triangles per boulder; at most eight per high-quality chunk). Their irregular fracture benches, asymmetrical bevels, vertex-coloured moss and base darkening preserve the geology's stylized silhouette. Legacy random-stream consumption is retained so the opposite bank's established gravel and boulder locations remain unchanged. Triplanar mineral grain and restrained quartz veining run in world space, with a quality-controlled derivative normal perturbation. River collision objects are unchanged.

The terrain shader now uses domain-warped, multiple-frequency texture samples and separate mineral and organic relief amplitudes instead of applying identical stone-shaped relief to the whole forest floor. Moss patches include narrow grass blades, and driftwood has filtered local-space bark ridges and end grain. The review adds a focused rock close-up and selects bank cameras by clearance from actual boulders and trees. The per-chunk review checks both boulder and ground-scatter triangle budgets.

Mineral close-ups also use broader cool/warm mottling and very shallow microrelief to avoid glittery, over-bumped stone in direct sun; organic floor tint includes muted exposed duff rather than uniformly green soil. The same mipmapped texture is shared throughout.


### Ground ecology and material integration

The third pass derives a continuous four-channel habitat field from the actual seeded forest stands (canopy cover, organic litter, root contact, meadow suitability). Neighbouring anchors overlap a one-chunk halo; identical world-space boundary rows evaluate identical values across the biome and terrain LOD transitions. Canopy cover drives brown forest duff, root-contact darkening and understory distribution. The field describes the undisturbed ground, so authored encounter clearing does not recolour or reshape terrain.

A stratified deterministic meadow grid grows curved grass blades and seed heads in moisture- and canopy-dependent colonies. Shared, lightweight geometry is animated with a rooted wind shader; low and balanced quality select fixed random ranks and distance limits cap the active batches. Exposed roots start at real tree bases and follow the rendered terrain using short tapered segments, disappearing into the soil. No new shadow-casting vegetation batches. All new and existing scatter tests reject boulder/trunk intersections against stable canonical footprints, including neighbouring chunks. Wet gravel and boulders now use the original high-quality layout at every tier, with fixed low-quality subsets. This intentionally changes the old low-only layout while preserving the established high-quality locations. Fallen wood is rejected when its endpoints cannot follow the ground.

The water and terrain now share the same linear sediment texture object and world-space projection. The wet margin uses terrain elevation as well as bank offset, blending exposed shingle into the submerged bed. The standalone world owns its fallback bed texture, while the game renderer borrows the water's texture without double-disposing. Regression tests cover habitat seams, exact trapezoid barycentrics, shared texture ownership, rank stability, roots, wind, boulder avoidance, clearing invariance and bounded cache lifetime. The live ground review adds meadow and root close-ups and measures both additional instance batches. No collision or simulation changes.


### Macro-scale surface craft

A deterministic, periodic 512² organic material rasterizes overlapping broadleaf fragments, conifer needles, woody splinters and exposed humus, including folded leaf shading, midribs, contact-edge darkening and shallow relief. World-space projection and slow domain warping break up repeated patches; the canopy field controls visibility and the amber biome warms the litter. The texture is linear data with mipmaps and no external assets.

Large stone shells use more asymmetric fracture outlines, coherent vertex moss, and crease-aware blended bevel normals. Triplanar mineral mottling and filtered lichen are shared with smaller cobbles and wet pebbles; roughness remains material-specific and microrelief amplitude is scaled down on the small stones. The high-quality anchor positions, triangle counts and collision behavior do not change. A forest-litter macro camera examines the real game terrain near its roots.


### Close-up meadow LOD refinement

The rendered meadow review revealed overly broad, flat blades. A shared three-tier blade skeleton now uses narrower grass blades, additional bend segments and a handful of fine seed stalks at near quality. The near, mid and far meshes reuse the same deterministic blade skeleton and instance transforms; quality and chunk distance select the geometry without reallocating the placements. Animated bounds cover the full stored instance capacity, including an initially hidden batch that later becomes visible. Roots follow four shorter, more deeply embedded segments instead of three longer exposed cylinders. Wet gravel normal relief now derives predominantly from the shared riverbed mask near the waterline, reducing warped cell patterns.


## Background environment art pass

The mountain renderer is isolated in `src/render/mountain-landforms.js`. The continuous, disjoint 320m tiles retain the original primary peak seeds and add independently seeded secondary shoulders and a remote skyline. Rotated anisotropic profiles, three crest architectures, branching avalanche gullies, cirques, weathered spurs and multi-scale erosion create more distinctive silhouettes. A shared 10m × 8m lattice with a normal halo preserves exact seams and bounded geometry (8,800 triangles per side per region; 176,000 across ten streamed regions). Elevation, slope, aspect and curvature determine snow retention, rocky scree and timberline masks. A linear, mipmapped material field adds oblique stone strata, fracture lines, snow drift variation and distant canopy texture; low quality skips its normal perturbation. No mountain transforms follow the player.

`src/render/sky-weather.js` generates one periodic 512² RGBA weather texture for independently advected cumulus and cirrus. Cloud bodies, column density, fibrous wisps and eroded edges use separate channels; several directional density samples approximate sunlit cloud edges and shaded undersides. Cloud projection uses world metres and shared time, so ordinary cameras and reflected rays use the same weather; a cheaper approximation supplies analytic water reflections when planar capture is unavailable. A deeper zenith and warm directional airlight remain consistent with the existing horizon haze. High, balanced and low use bounded sample counts; there is no external asset, full-screen raymarch or gameplay/weather simulation change.

The horizon review now includes massif close-up, elevated panorama, cloud, high cirrus and advected-weather cameras in addition to all existing biome, quality, diagnostic and motion views. Tests cover seed determinism, support bounds, mask diversity, exact shared seam rows, linear texture data, weather motion, quality, uniform sharing, resource disposal and actual WebGL shader compilation. Hardware frame-rate and subjective art approval still require device review.

The timberline also has deterministic instanced evergreen silhouettes rooted on the actual triangulated mountain surfaces, with forest/snow/slope rejection and a check against the overlapping valley floor. Each tile holds at most 72 trees; quality and region distance thin a stable ranked prefix. The massif material borrows the same cloud texture and clock as the sky and water to produce soft, moving cloud attenuation on exposed slopes; low quality skips this sample. The shared geometry is disposed only once when the world is destroyed.

## CI review recovery

Each visual workflow retains all its review views and assertions, supports manual dispatch (the workflow must exist on the default branch for GitHub to expose the dispatch button), and cancels only obsolete runs of the same workflow/ref. The living-river matrix caps concurrent jobs at two without dropping any case. All changes in shared rendering code now trigger the ground and whitewater reviews. The production workflow still builds any manually selected branch but publishes Pages only from main, never from a feature branch or pull request.

Both WebGL review runners discover an installed Chrome/Chromium executable, respect an explicit CHROME_BIN override, validate the DevTools port, and wait for the page target. The scene review runner now exits promptly when its server, browser or DevTools connection fails, surfaces shader/browser errors during polling, and writes a JSON summary including failure-stage logs. The same runner settings and actual scene assertions apply; a missing browser or failed render is a failure, not a skip. The repository-side changes do not override a GitHub account or service restriction that prevents the workflow from being scheduled at all.
