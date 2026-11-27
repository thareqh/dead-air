# DEAD AIR — Tuning Table

Status: M0 draft. These values will live in `src/data/tuning.json`; code reads
them from there and nowhere else. This file is the human-readable mirror and
records why a value changed.

## Player

| Key | Value | Unit |
|---|---|---|
| player.speed.crouch | 1.2 | m/s |
| player.speed.walk | 2.4 | m/s |
| player.speed.sprint | 4.8 | m/s |
| player.speed.recorderMultiplier | 0.5 | × |
| player.eyeHeight.stand / crouch | 1.65 / 1.0 | m |
| player.capsuleRadius | 0.3 | m |
| player.stamina.sprintSeconds | 6 | s |
| player.stamina.recoverSeconds | 4 | s |
| player.interact.range | 2.0 | m |
| player.peek.offset / roll | 0.35 / 8 | m / deg |
| player.holdBreath.max | 8 | s |
| player.holdBreath.cooldown | 6 | s |
| player.inventory.slots | 6 | |
| camera.fov.base / sprint / chase | 70 / 76 / 80 | deg |
| camera.bob.walk / sprint | 0.025 / 0.05 | m |
| camera.landDip | 0.08 | m |

## Flashlight

| Key | Value | Unit |
|---|---|---|
| flashlight.chargeSeconds | 90 | s |
| flashlight.dimLastSeconds | 20 | s |
| flashlight.windSeconds | 3 | s |
| flashlight.shadowMapSize (Medium) | 1024 | px |
| flashlight.angle / range | 28 / 18 | deg / m |

### Flashlight beam (added at M2)

| Key | Value | Note |
|---|---|---|
| flashlight.intensity | 170 cd | 70 was too dim once the cookie texture was applied |
| flashlight.angleDeg / penumbra | 28 / 0.35 | |
| flashlight.followRate | 14 | how quickly the hand catches up with the head |
| flashlight.hand | 0.22, -0.2, -0.1 m | lamp position relative to the eye |
| flashlight.cone | 5 m, strength 0.07 | additive beam volume |

## Noise radii

| Action | Radius (m) |
|---|---|
| Crouch step | 1.5 |
| Walk step | 5 |
| Sprint step | 12 |
| Water multiplier | ×2 |
| Door, slow | 2 |
| Door, normal | 7 |
| Door, slammed | 18 |
| Flashlight winding (continuous) | 8 |
| Thrown object, at impact | 15 |
| Radio switched on (continuous) | 14 |
| Empty-stamina breathing | 4 |
| Held breath | 0 |
| Tape playback, speaker | 6 |
| Wrong reel order burst | 12 |
| Puzzle lock (console tuned) | 10 |

## Awareness

| Key | Value |
|---|---|
| awareness.gainPerLoudness | 0.45 per event at loudness 1.0 |
| awareness.decayPerSecond | 0.06 |
| awareness.threshold.suspicious | 0.3 |
| awareness.threshold.investigate | 0.6 |
| awareness.threshold.chase | 1.0 |
| awareness.touchRadius | 0.8 m (instant chase) |

## Listener

| Key | Value | Unit |
|---|---|---|
| listener.speed.patrol | 1.3 | m/s |
| listener.speed.investigate | 2.2 | m/s |
| listener.speed.chase | 5.2 | m/s |
| listener.chase.turnPenalty | 0.55 | × speed above 60°/s turn |
| listener.door.openDelay | 1.5 | s |
| listener.investigate.linger | 6–10 | s |
| listener.search.radius | 8 | m |
| listener.search.recentNoiseWindow | 5 | s |
| listener.search.randomCheckChance | 0.15 | |
| listener.chase.loseAfter | 8 | s |
| listener.stagger.duration | 2.5 | s |
| listener.attack.range | 0.9 | m |
| listener.lure.minInterval | 90 | s |
| listener.patrol.listenPause | 3–6 | s |

## Director

| Key | Value | Unit |
|---|---|---|
| director.relief.afterChase | 60–90 | s |
| director.safeTooLong | 150 | s |
| director.maxCampHidingSpot | 20 | s |
| director.minSpawnDistanceOutOfView | 14 | m |
| director.targetEnemyOnScreenShare | ≤ 0.40 | of play time |

## Difficulty multipliers

| Setting | Hearing radii | Chase speed | Random locker check | Awareness decay |
|---|---|---|---|---|
| Story | ×0.75 | ×0.9 (4.68 m/s) | 0.05 | ×1.4 |
| Standard | ×1.0 | ×1.0 | 0.15 | ×1.0 |
| Nightmare | ×1.25 | ×1.06 (5.5 m/s) | 0.30 | ×0.75 |

## Fear

| Key | Value |
|---|---|
| fear.proximity.start / full | 14 m / 3 m |
| fear.riseRate / fallRate | 0.5 / 0.12 per s |
| fear.heartbeat.bpm | 60 → 150 |
| fear.vignette | 0.25 → 0.7 |
| fear.chromaticAberration | 0 → 0.006 |
| fear.lowpassHz | 20000 → 1800 |

## Puzzles and hints

| Key | Value |
|---|---|
| hint.idleSeconds | 180 |
| generator.pullTaps / window | 3 taps / 0.35 s each |
| tuning.matchTolerance / hold | 4% / 3 s |
| drain.duration | 40 s |

## Quality presets

| Preset | Render scale | Shadows | Bloom | SSAO | Texture max |
|---|---|---|---|---|---|
| Low | 0.70 | blob only | off | off | 512 |
| Medium | 0.85 | 1024 flashlight | on | off | 1024 |
| High | 1.00 | soft, 1024 | on | on | 2048 |

Dynamic resolution: steps of 0.05 between 0.6 and the preset scale. Drop when
the 30-frame average exceeds 18.5 ms; raise after 3 s steady below 17.2 ms,
and not within 5 s of a drop. (Changed at M1 from "raise below 14 ms": with
vsync at 60 Hz a frame never measures under 16.6 ms, so that rule could never
fire.) Frames over 250 ms are ignored by the benchmark and the scaler, since
they mean the app was backgrounded.

Changed at M1: no downward velocity is applied while grounded. A constant
push made Rapier's character controller lose a whole step of movement every
30 to 100 steps on flat ground; snap-to-ground (0.3 m) keeps contact instead.

Level rule found at M1: auto-step probes 0.3 m upward, so stairs need at
least body height + 0.3 m (2.1 m) of headroom above every tread.

## Desktop and gamepad bindings (testing)

| Action | Keyboard / mouse | Gamepad |
|---|---|---|
| Move / look | WASD or arrows / mouse (click to capture) | left stick / right stick |
| Sprint | Shift | RT or L3 |
| Crouch (toggle) | C or Ctrl | B |
| Interact | E | A |
| Flashlight | F | Y |
| Recorder | R | X |
| Peek left / right | Z / X | LB / RB |
| Hold breath | Space | LT |
| Pause | Esc | Start |
| Perf HUD | F3 | — |

## Performance budgets (Medium)

| Budget | Limit |
|---|---|
| Draw calls in view | < 150 |
| Triangles in view | < 300,000 |
| Texture memory per chapter | < 250 MB |
| Total download | < 150 MB |
| Chapter load | < 6 s |
| Worst frame during play | < 50 ms |
| Reload after death | < 3 s |

## Look and sound (added at M2)

| Key | Value |
|---|---|
| post.bloom | intensity 0.7, threshold 0.85, smoothing 0.25 |
| post.grain | 0.09 (overlay) |
| post.vignette | offset 0.36, darkness 0.5 |
| post.probeIntensity | 0.45 (room reflection probe) |
| Switchboard room exposure | 1.3 |
| Switchboard room fog | exponential, density 0.045, colour #070a10 |
| audio.reverb.office | 0.55 s, wet 0.22, damping 3.8 kHz |
| audio.reverb.corridor | 1.3 s, wet 0.30, damping 3.0 kHz |
| audio.reverb.hall | 2.8 s, wet 0.38, damping 2.6 kHz |
| audio.reverb.tunnel | 3.6 s, wet 0.45, damping 1.8 kHz |
| audio.step (metres per footfall) | walk 0.78, sprint 1.15, crouch 0.6 |
| audio.stepGain | walk 0.5, sprint 0.9, crouch 0.16 |

Bake settings for a room live in its level JSON under `bake` and `lights`
(lookdev: 24 texels per metre, 48 gather rays, 2 bounces, emax 16).

## The Listener (added at M4)

All values live in `tuning.json` under `listener`, `director`, `difficulty`,
`nav` and `death`, and match the tables above. Notes on what was built:

- Navigation is a 0.25 m walkable grid built from each level's solid boxes
  (`src/ai/NavGrid.ts`), not a polygon navmesh. Noise is weakened by walking
  distance on that grid, which is how walls muffle sound.
- Its body is a jointed figure animated in code (`src/ai/ListenerBody.ts`),
  not a skinned glTF with baked clips.
- Added rule: during a chase, if the sound keeps coming from a hiding spot it
  is standing beside, it opens that spot after 2.2 s.
- It ignores the noise of doors it opens itself.
- After a search that finds nothing, its awareness drops below the suspicious
  threshold so it does not loop back to the same sound.
- Dev keys: J brings it in now, B shows its path and noise rings, T toggles
  the stand-in threat, L reloads the checkpoint, N starts a new game.

## Cinematics, voices and music (added at M5)

- Sequences live in `src/data/sequences.json` and are played by `src/story/Sequencer.ts`.
  A sequence can be skipped (hold Use for 0.6 s) only after it has been seen
  once; seen sequences are stored in the save. Steps marked `essential` still
  run when skipped.
- Chapter 1 beats: `ch1_intro` (new game), `ch1_own_voice` (picking up tape
  T03 in the Chief's office), `ch1_power` (third fuse), `ch1_first_sighting`
  (stepping into the corridor after the power is on), `ch1_it_passes` (the
  creature stops beside the locker you are in during the first hunt).
- First hunt: the creature is in "mercy" mode (it searches but never opens a
  hiding place). The stairwell lock re-engages while the lights are out and
  releases when the creature has left.
- Music layers fade by the creature's state: unease (suspicious, investigating,
  luring), pulse (searching, staggered), percussion (chasing). Music ducks to
  30% under any voice clip.
- Lure lines: when the creature lures, it plays one of the six mimic clips in
  `voices.json` → `lures` from its head; subtitles show within 14 m.
- Dev URL flags: `?new=1` skips the title and starts a new game, `?play=1`
  skips the title and continues, `?nointro=1` skips the intro cinematic.

## Sound: the creature's voice and psychological events (added after M5)

Creature voice (src/audio/CreatureVoice.ts):

| State | Breath gain | Breath rate | Babble gain |
|---|---|---|---|
| PATROL | 0.55 | 1.0 | 0.30 |
| INVESTIGATE | 0.65 | 1.12 | 0.15 |
| SEARCH | 0.60 | 1.04 | 0.22 |
| CHASE | 1.0 | 1.45 | 0 |
| ATTACK | 1.0 | 1.6 | 0 |
| SUSPICIOUS, LURE | **0** (it stops breathing to listen; fades out over about 40 ms) | | 0 |

- An inhale plays on PATROL/SEARCH/INVESTIGATE → SUSPICIOUS.
- A shriek plays when a chase starts (with the sting at 0.6 beneath it).
- A groan plays every 11–25 s while it patrols or searches.

Dread events added (src/gameplay/Dread.ts), with the seconds before each can repeat:

| Event | Weight | Repeat | What happens |
|---|---|---|---|
| musicBox | 0.6 | 240 s | Music box winding down in a far room |
| phone | 0.5 | 300 s | Old telephone rings four times, far off |
| name | 0.3 lit / 0.7 dark | 200 s | Her brother's voice says "Mara?" 5 m behind (subtitled "?") |
| turnAround | 0.6 | 260 s | Whispered "Turn around." at the neck; 0.4 s later the figure is placed where she is not looking |
| laugh | 0.4 | 320 s | Mara's own voice laughing, far off |
| voices | 0.7 | 150 s | The babble of every stolen voice through a wall |
| whisper | (existing) | | Now a whispered word: Mara / Behind you / It hears you / Don't breathe / I'm here |
| static | (existing) | | 45% chance of a voice in it (EVP), 25% chance of the old whisper |

- Figure seen: dead silence (dropout) for 1.3 s, tinnitus inside the head, then the sting 1.0 s later.
- Building settling: every 4–13 s, a creak (40%), drip (30%) or pipe tick (30%) plays 3–10 m away in a random direction.
- Music: unease is a bowed C–C#–D cluster with a tremolo F# (max gain 0.24). The riser is a Shepard–Risset rise that only plays in CHASE and ATTACK (max gain 0.16).

## Creature look, uncanny motion, first-person hand (added after the "more disturbing" review)

- **Skin** (`src/main.ts`, Listener material): baked maps from `tools/blender/listener_skin.py`, colour multiplier `#383838`, double-sided (the inside of the open mouth faces away from the camera). Rebuild with `blender -b -P tools/blender/make_listener.py`; look-dev renders with `tools/blender/preview_listener.py -- <dir>`.
- **Uncanny motion** (`src/ai/ListenerBody.ts`): stop-motion holds of 0.07–0.33 s every 2–7 s (0.9–3.4 s in a chase; never while grabbing or reeling); 22% of listening head-tilts roll slowly to 1.25–1.5 rad and snap back; spasms every 2.5–8.5 s while standing; on patrol with nothing to listen to it turns to the nearest wall within 1 m and rocks there.
- **Apparitions** (`src/gameplay/Dread.ts`): a still copy of the real body (`ListenerBody.makeFigure`), either back turned with its head hung or facing you with its head rolled over. Seeing it causes 1.3 s of dead silence (`AudioManager.dropout`) with tinnitus, then the sting.
- **Hand** (`tuning.json` → `flashlight.handModel`): `along` 0.055 m (where on the grip the hand sits), `rollDeg` 0 (turn about the grip), `scale` 0.95.
- **Dev hooks** on `window.__game`: `setTorch(true)` switches the torch on; `flashlight.setHandRoll(deg)` turns the hand live.

Voice clip options (src/data/voices.json, clips.<id>; used by tools/audio/make_voices.mjs for AI placeholder lines):

| Option | Meaning | Used on |
|---|---|---|
| speed | Multiplies the character's Kokoro speed | cine_toby_warning 1.12 (no time left), cine_toby_lure 0.86 (too calm: the creature in his voice) |
| whisper | 0..1, how much of each line is whispered before the clip's treatment | cine_toby_warning 0.85 (urgent whisper under tape hiss) |
| gap | Seconds between lines, instead of the treatment's default | cine_toby_warning 0.35, cine_toby_lure 0.85 |

## Chapter 1 polish: navigation, dressing, torch exposure

- **Dressing** (`entities.dressing` in the level, `src/world/Dressing.ts`): door plates (cream laminate, engraved), the fire evacuation plan with "you are here" by the start (drawn from the level's own room zones by tools/textures/make_paper.ps1), and Toby's marker warnings (IT HEARS YOU; IF YOU HEAR ME CALLING YOU, DON'T ANSWER; tally marks; SAY NOTHING). Hung at run time, not baked; text lives in `story.json` → `dressing`.
- **Pickup glints** (`src/gameplay/Glints.ts`): a small star on fuses and tapes, only inside the torch beam (5°–15° from its centre), within 7 m, depth tested so walls hide it.
- **Torch and exposure** (`flashlight.intensity` 80; `post.adaptation.nearTo` 3.4, `nearFloor` 0.15): when the torch is on, exposure follows the distance to whatever is in the middle of the view, as (distance / 3.4)^1.6, never below 0.15. A sign or note at arm's length is readable instead of a white disc, and the beam still reaches the end of the corridor.
