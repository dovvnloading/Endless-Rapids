# Living River — expansion plan and implementation log

## The addition

Give Endless Rapids a world worth noticing. Keep the whitewater expedition at
the center, then give its banks inhabitants, habits, signs of past journeys, and
a little folklore. A fisherman should already be fishing when the kayak arrives;
a deer should notice the paddler; a mysterious figure should feel briefly
witnessed, rather than like another obstacle placed in the racing line.

This branch is the durable working home for the addition. Commit the plan first,
open a draft PR, then push implementation and verification checkpoints. The PR
targets current `main`; the existing atmospheric-horizon PR remains independent.

## Creative pillars

1. **Inhabited, with room to breathe.** Human scenes and wildlife alternate with
   quiet stretches. Seeded placement, bank choice, animation phases, and biome
   weights give repeat outings a different rhythm.
2. **Small stories in motion.** Fishing rods and lines move, a ranger acknowledges
   a passing boat, smoke drifts from a contained campfire, deer turn, and birds
   take flight.
3. **Folklore with a setup.** Oversized footprints foreshadow a rare Bigfoot
   encounter. A shaggy silhouette peers from the bank and retreats into the
   forest. Seeded opportunities make the mystery findable and replayable.
4. **A reason to observe.** A persistent field journal collects encounters across
   expedition and free paddle. Discovery needs no aiming mechanic and does not
   change competitive scores, hull damage, or the safe course corridor.
5. **Refinement throughout.** Restrained feedback, accessible journal controls,
   reliable pause/retry behavior, grounded props, efficient streaming, and
   consistent content across graphics presets are part of the feature.

## Content for this PR

| Encounter | Scene and behavior | Role |
| --- | --- | --- |
| River angler | Fisherman, animated rod and line, float, tackle, passing greeting | Early proof that the river is inhabited |
| Riverside camp | Tent, gear, stool, contained embers, drifting smoke | A small story left on the shore |
| Deer family | Doe and fawn, attentive heads and retreat movement | Quiet wildlife encounter |
| Otter pair | Two low silhouettes, curved tails, playful shore motion | Character at the waterline |
| Heron | Long legs, curved neck, sharp beak, startle/takeoff | A distinct wildlife silhouette |
| Trail ranger | Outdoor figure, trail sign, wave | Human connection and route context |
| Fishing cabin | Weathered hut, porch/dock, canoe and belongings | A memorable river landmark |
| Trail cairn | Balanced stones and trail marker | Evidence of earlier journeys |
| Unusual tracks | Oversized footprints and disturbed branches | Bigfoot foreshadowing |
| Bigfoot | Tall, broad, long-armed figure; watch, turn, withdraw | Signature rare discovery |

The release uses procedural geometry and animation matching the existing art
direction. It adds no remote assets or runtime service dependency.

## Encounter direction

- Generate scenery from a random stream independent of course/hazard generation.
- Use spaced sectors and biome weighting; guarantee an early angler scene.
- Place scenes on a sampled bank surface, outside the playable channel.
- Schedule a rare Bigfoot opportunity in each roughly 1.8 km chapter, with tracks
  one sector earlier on the same bank. Opportunities must be visible from a
  normal downstream camera, without waiting for an extremely unlikely roll.
- Discover encounters during an observable approach window, once per site.
- Animate approach reactions consistently across frame rates and detail settings.
- Do not collect discoveries on the title screen or while paused.
- Keep generated sites, active meshes, and deduplication state bounded on long runs.
- Retry the same seed to reproduce the same route and scenery.

## Player experience

The river stays the main screen. A compact sighting card identifies the scene and
bank; it does not compete with damage or gate feedback. The field journal is
available from basecamp, pause, results, and a small HUD control / **J** shortcut.
Opening it during play pauses the outing. Unseen entries offer hints; discovered
entries reveal field notes and a sighting count. Rare entries retain mystery
until discovered. Results show encounters noticed this outing.

Journal saves are separate from score records. Data is validated, bounded, and
kept in session memory if browser storage fails. Free paddle can fill the journal
without changing competitive bests.

## Implementation map

| Area | Responsibility |
| --- | --- |
| `src/game/encounters.js` | Catalog, deterministic placement, lifecycle and observations |
| `src/render/river-life.js` | Procedural scenes, actor animation, quality and resource lifecycle |
| `src/render/world.js` | Shared bank-height/shoreline sampling and scenery clearings |
| `src/render/renderer.js` | Integrate river life into the scene and graphics presets |
| `src/game/persistence.js` | Independent, versioned journal persistence and validation |
| `src/ui/interface.js`, `src/ui/style.css` | Journal, discovery feedback, controls and results |
| `src/main.js` | Run/menu separation, events, pause/retry, journal integration |
| `src/game/audio.js` | Restrained procedural discovery and encounter cues |
| `tools/living-river-review.html` | Repeatable real-renderer scene review |
| `tests/` | Determinism, bounded streaming, discovery, persistence and geometry |

## Verification gates

- [x] Catalog/generation: deterministic seed, distinct seeds, biome variety,
  spacing, safe-bank placement, rare-event/clue relationship.
- [x] Lifecycle: one discovery per site, no title/pause discoveries, deterministic
  retry, bounded memory during long journeys.
- [x] Persistence: malformed/unknown data, bounds, storage failure, no changes to
  competitive records.
- [x] Assets: all ten scenes build with finite geometry and transforms; quality
  changes and disposal preserve bounded resource ownership.
- [x] Full existing test suite and production build.
- [x] Real WebGL captures of all ten scenes, Bigfoot retreat, angler and Bigfoot
  kayak views, plus representative balanced and performance frames.
- [x] Automated Chrome checks: launch, natural discovery, journal, keyboard focus,
  pause/resume, narrow-screen layout and storage reload.
- [x] Push final source, verification notes, and remaining limitations to the PR.
  Keep the PR open for review; do not merge or publish automatically.

### Verified result and remaining hands-on review

Source checkpoint `3c2607e407124dc0c1240257fef93a9c87d8cdbd` passes
[82 tests and the production build](https://github.com/dovvnloading/Endless-Rapids/actions/runs/47011975097).
The [Living River Chrome review](https://github.com/dovvnloading/Endless-Rapids/actions/runs/47011975042)
passes all 15 scene cases and saves 19 screenshots, with no recorded runtime,
console, or shader errors. Its
[screenshot and diagnostic artifact](https://github.com/dovvnloading/Endless-Rapids/actions/runs/47011975042/artifacts/15676030291)
contains the complete review. Forest regression captures also
[pass](https://github.com/dovvnloading/Endless-Rapids/actions/runs/47011975082),
and whitewater regression captures
[pass](https://github.com/dovvnloading/Endless-Rapids/actions/runs/47011975105).

The UI check discovers the opening angler through normal Free paddle movement,
opens the journal with **J**, wraps **Tab** and **Shift+Tab** inside the dialog,
closes with **Escape**, checks that the paused river remains still, and resumes
movement. Reopening notes does not duplicate discoveries. The 1440 × 900 desktop
and 390 × 844 mobile layouts fit the viewport without horizontal overflow, and a
reload retains the observed angler and all ten journal cards. The final captures
were inspected: Bigfoot is visible beside his cedar from the kayak, scene props
sit on cleared banks, and both journal layouts remain readable.

The workspace's managed preview relay is unavailable, so the browser evidence
comes from Chrome in CI. These software-renderer captures do not establish
real-device frame rates, physical touch handling, or sound quality. Hands-on
phone/tablet steering, sustained play through results/retry, and headphone
balance remain useful reviewer checks. Deterministic retry, observation
lifecycle, persistence fallbacks, and audio node cleanup have automated tests.

## Expansion hooks after this release

Future additions can use the same encounter system: seasonal anglers, abandoned
survey stations, canoe portages, beaver engineering, salmon runs, weather-specific
animal behavior, regional field notes, and optional photography. These are future
directions, not promises hidden in this PR's scope.

## Checkpoints

- **Plan:** scope, content catalog, integration boundaries, and release gates
  recorded before implementation.
- **Encounter system:** seeded placement, all ten catalog entries, bounded
  streaming and observations; twelve focused tests pass.
- **Journal and sound:** journal persistence, accessible UI and bank-local sound
  cues saved to the PR branch; the checkpoint passes GitHub's build workflow.
- **Integration:** clearings preserve terrain and unaffected random placement;
  only scene-adjacent chunks rebuild. Discovery lifecycle and audio cleanup are
  covered. All 75 tests present at this stage pass locally.
- **Visual review infrastructure:** the workspace's managed preview relay is
  unavailable. Add repeatable WebGL captures and UI smoke checks to GitHub
  Actions; do not claim local interactive browser verification.
- **Complete implementation:** all ten scenes, procedural animation, journal integration,
  grounded clearings, results counts, audio cues, and review tools are connected.
  All 82 tests pass. The production build succeeds with a separate cacheable
  Three.js engine chunk and no oversized-chunk warning. Visual and UI CI review
  is the remaining gate.
- **First WebGL review:** all ten encounter scenes and the three graphics presets
  render without runtime or shader errors. Forest and whitewater regression
  workflows pass. A natural Free paddle sighting reaches the journal; the browser
  check exposes a modal Tab focus leak, now fixed with explicit boundary wrapping.
  Visual inspection also moves Bigfoot slightly riverward to clarify his initial
  silhouette. The next review adds a kayak-camera Bigfoot frame and gives natural
  gameplay more time on the software renderer.
- **Verified release candidate:** the repeat review passes all 15 scene cases
  and the complete journal flow, producing 19 screenshots. The focus leak is
  resolved, the kayak view confirms Bigfoot's visibility, and both journal
  layouts pass inspection. The source is saved on the open PR with the plan,
  regression checks, reproduction tools, and explicit review limitations.
