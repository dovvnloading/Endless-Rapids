# Endless Rapids — design and production plan

## Creative direction

A premium outdoor expedition: photographic water and atmospheric light meeting finely sculpted voxel geology. Moss, mineral seams, needle-like evergreen foliage, wet granite, drifting mist and a bright vermilion expedition kayak. Avoid large toy blocks. The screen is the landscape; restrained ivory typography, deep green glass and acid-lime accents support it.

The title scene is the live game world, not a static illustration. Strong visual hierarchy: small expedition mark, enormous condensed title, compact invitation, one decisive launch button. A discreet route card and exploration instruments frame the landscape.

## Playable loop

1. Launch an endless whitewater run or a peaceful free-paddle session.
2. Steer with A/D, arrow keys, drag or touch controls. Forward current is automatic.
3. Thread green slalom gates for points and clean-run multipliers. Avoid submerged rocks and driftwood. Near misses reward confident lines.
4. Hold Space / Shift / touch surge to spend stamina for a faster sprint. Stamina replenishes when released. S/back braces and slows the kayak.
5. Read an uncluttered HUD: distance, score, hull condition, flow/stamina and next gate. Difficulty and scenery evolve with distance.
6. Pause, tune graphics and audio, resume, restart, or return to basecamp.
7. Finish with a clear run summary and locally saved personal records. Free paddle has no hull damage and keeps the river open for exploration.

## Architecture and ownership

- `src/game/river.js`: pure shared river geometry, random source and biome definition.
- `src/game/simulation.js`: deterministic fixed-step game state; object spawning, collision, scoring, and run events. No rendering or DOM.
- `src/game/audio.js`: gesture-started procedural river ambience, paddle/impact/gate cues, mute and volume.
- `src/render/world.js`: streamed terrain, micro-voxel rocks, trees, distant mountains and world props.
- `src/render/kayak.js`: detailed paddle, paddler and kayak assembly and animation.
- `src/render/renderer.js`: Three.js scene, lighting, camera, water shader, particles, obstacle meshes, animation and adaptive quality.
- `src/ui/interface.js` and `src/ui/style.css`: responsive menus, HUD, settings, accessible dialogs, results, records and touch controls.
- `src/main.js`: input, state orchestration, persistence and lifecycle.

## Technical strategy

Three.js + Vite, deployed as a static site with relative asset URLs. Procedural geometry and shaders avoid large external assets or third-party runtime requests. Stream bounded world chunks and use instanced micro-voxel meshes. Filmic tone mapping, soft shadows, layered fog, animated normals, Fresnel reflection, river foam, spray, wake and warm directional light. Adjustable detail and pixel ratio control the GPU cost. No account, database or API key is required.

## Release gates

- Pure simulation tests: seeded generation, valid spawning, scoring, damage/invulnerability, sprint recovery, pause and free-paddle behavior.
- Production build and relative asset validation.
- Browser playtest of title, launch, steering, pause/resume, settings, retry, persistence and responsive layout.
- Inspect actual rendered frames and resolve visual defects and browser errors.
- Commit full source and publish through GitHub Actions to GitHub Pages.
- Check the production deployment and test its real public URL.

## Quality promise

Deliver a complete, original, replayable browser game with a coherent art direction. Treat AAA as the aspiration for presentation and craft, not a claim about production budget or parity with a large studio release. Keep verified results separate from untested hardware assumptions.
