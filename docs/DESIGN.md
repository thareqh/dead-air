# DEAD AIR — Design Document

Status: M0 draft, awaiting approval. Companion files: STORY.md (script),
TUNING.md (all numbers), ASSETS.md (asset plan and licence register).

## 1. Pillars

1. **You are heard, not seen.** The enemy is blind. Every action has a sound
   cost. Light is free; noise is the currency.
2. **Listening is a verb.** The recorder turns hearing into an active tool:
   locate the threat, solve puzzles, read the story.
3. **Dread over shock.** 60 percent or more of play time has no enemy on
   screen. Five jump scares in the whole game, all listed in STORY.md.
4. **The body never leaves.** First person throughout, including cinematics.

Originality: story, names, setting, creature, UI and mechanics mix are written
for this project. The signature loop (wind-up light whose *winding* is the
risk, a blind enemy tracked with a directional microphone, a voice that speaks
early) is our own combination.

## 2. Core loop

```
 explore in the dark ──► light fades ──► wind it (noise) ──► Listener reacts
        ▲                                                         │
        │                                                         ▼
 find tape / note / key ◄── solve under threat ◄── hide, distract, hold breath
```

Moment to moment the player trades three resources: light (90 s per wind),
stamina (6 s sprint) and silence (the awareness meter they cannot see directly
but can estimate with the recorder).

## 3. Chapters, timing and checkpoints

| Chapter | Target | New mechanic | Checkpoints (auto-save) |
|---|---|---|---|
| Prologue: The Road | 3 min | move, look, interact, flashlight | start; shed entered |
| 1: Reception and Offices | 8 min | recorder / microphone | start; before own-voice set-piece; generator running; before first sighting; after first hide |
| 2: The Archive | 10 min | noise management | start; logbook read; each reel (3); before maze set-piece; vault open |
| 3: Quarters and Sublevel | 10 min | distraction, water | start; before Toby's door; locker open; valves done; before tunnel chase; bulkhead |
| 4: Transmitter Hall | 8 min | tuning | start; each console (3); cage open |
| Ending | 3 min | choice | before choice |

Total 42 min target. Longest gap between checkpoints: about 3 minutes.

## 3b. One building (as built, 2026-11-20)

The chapters are no longer separate levels. Halden Ridge is one building with four floors, all in one
world (`src/world/Building.ts`), and you can go back up and down freely:

| Floor | Level | Place in the building | Way down | Way back up |
|---|---|---|---|---|
| Ground floor | `ch1` | origin | stairwell door (once the power is on) | — |
| B1, the archive | `ch2` | +17.2 east, 4.6 down | service lift (once the key is turned) | stairwell door behind you |
| B2, staff quarters | `ch3` | under the lift | cable-tunnel bulkhead (once drained) | the lift |
| B2 east, transmitter hall | `ch4` | end of the tunnel | — | the bulkhead |

- **Loading.** The floor you start on loads first; the floors above and below it stream in behind it (and so on as you go), so a phone never holds floors you have not come near.
  Only the floor you are on is drawn. Going through a stairwell door, the lift or the bulkhead is a
  short walk in the dark (fade, sounds), during which the next floor's shaders compile.
- **The creature.** One Listener, always on your floor. If it is chasing or searching when you go
  through, you hear it at the door a few seconds later, and it comes through once you have stepped
  away from it. The first time you reach a floor, it never follows (that floor's story opens instead).
- **Story.** Each floor keeps its own script and its flags (saved as `ch3.drained` and so on). The
  objective follows the deepest floor you have reached. The ground floor's story is in `src/main.ts`.
- **Saves.** One save for the building (`chapter: "building"`), at checkpoints and at the foot of each
  way you come through (`arrive:<way>`). The chapter list starts a fresh game at that floor's door,
  with the floors above it done.
- **Bigger floors with loops** (each a way round to lose it, with new hiding places and a radio):
  ground floor staff room (corridor, reception and utility doors); B1 south wing (service passage,
  back corridor to the lift lobby, dubbing room, plant room, washroom, storage cage); B2 east wing
  (service corridor, duty office, showers, infirmary, a dry door into the pump room); transmitter
  hall south gallery (two doors from the hall, battery room, generator room, workshop).

## 4. Level maps (top-down, 1 character ≈ 1 m wide, not to exact scale)

Legend: `D` door, `L` locked door, `H` hiding spot, `T` tape, `N` note,
`F` fuse, `R` radio (distraction), `P` patrol waypoint, `*` checkpoint,
`S` player start, `X` chapter exit, `~` water, `=` carpet runner (quiet).

### 4.1 Prologue — The Road

```
                         N ▲              [ANTENNA MAST]
  ┌──────────────── STATION FACADE (main doors chained) ──────────────┐
  └──────╥─────────────────────────────────────────────────────────────┘
   ┌─────╨──────┐
   │ GENERATOR  │ X  service door → Chapter 1
   │ SHED  T01  │
   │ generator *│
   └─────L──────┘  chain: bolt cutters
         │
   . . . yard, snow, oil drums . . .
         │
   ══════╪══════  GATE  (N02 seal notice)
         │
         │  road, 120 m, pines both sides, falling snow
         │
       [CAR] S   glovebox N01, boot: cutters + flashlight
```

### 4.2 Chapter 1 — Reception and Offices (ground floor)

```
 ┌───────────┬──────────────┬───────────────────┬──────────────┐
 │ MAINT.    │ SWITCHBOARD  │   OPEN OFFICE      │ CHIEF'S      │
 │ OFFICE    │  T04 F15 H   │  T05 N04 N06 N07   │ OFFICE       │
 │ fuel F5   │  mic pickup  │  H(desk) H(desk)   │ T03 F30   *  │
 │ N05       │              │                    │              │
 ├────D──────┴──────D───────┴────────D──────────┴──L(1403)─────┤
 │  S  WEST CORRIDOR                       EAST CORRIDOR    P   │──┐
 ├──D────────┬───────────────────D────────┬─────────D──────────┤  │X stairwell
 │ service   │      RECEPTION             │ UTILITY  │ LOCKER  │  │  (maglock)
 │ corridor  │  desk T02  N03  plaque     │ fuse box │ ALCOVE  │──┘
 │ to shed   │  (main doors chained)      │   *      │ H H H * │
 └───────────┴────────────────────────────┴──────────┴─────────┘
```

Flow: reception → switchboard → maintenance → open office → Chief's office →
back to shed (generator) → utility (fuses) → east corridor sighting → chase
west-to-east into the locker alcove → stairwell.

### 4.3 Chapter 2 — The Archive (basement level 1)

```
 ┌────────┬──────────────────────────────────────────┬─────────┐
 │ STAIR  │  A  B  C  D  E  F  G  H   (open stacks)  │ COLD    │
 │ S *    │  ║  ║  ║  ║  ║  ║  ║  ║   P          P   │ STORE   │
 ├───D────┤  ║==║==║==║==║==║==║==║                  D  T08 H │
 │ARCHIV. │  ║  ║  ║  ║  ║  ║  ║  ║   H(cabinet)     │         │
 │ DESK   ├──────────────────────────────────────────┴────┬────┤
 │N08 T06 │  SHELVING MAZE   rows I–P                     │VAULT│
 │N09 N12 │  ┌─╥──╥─┐ ╥ ┌──╥──┐   set-piece aisle K/L     │ L   │
 │ H(desk)│  │ ║==║ └─╨─┘  ║  │   T09 at row M   P        │N10  │
 ├───D────┤  │ ╨  ║ ══════ ╨  │   H(curtain) at row O     │N11  │
 │LISTEN. │  └────╨───────────┘                      *    │key  │
 │ BOOTH  ├───────────────────────────────┬───────────────┴──D─┤
 │T07  H  │  TRIPLE-DECK READER  *        │  SERVICE LIFT   X   │
 └────────┴───────────────────────────────┴─────────────────────┘
```

### 4.4 Chapter 3 — Staff Quarters (basement level 2) and Sublevel

```
 QUARTERS                                          SUBLEVEL (below)
 ┌────────┬───────────┬───────────────┐            ┌──────────────────┐
 │ LIFT   │  MESS     │  KITCHEN      │            │ PUMP ROOM  *     │
 │ S *    D  N13 R  H D  T10 N15  R   │            │ valves 1 2 3 4   │
 ├───D────┴─────D─────┴───────────────┤            │ diagram N16 T12  │
 │        BUNK CORRIDOR    P     P    │            └───────D──────────┘
 ├──D─────┬──D──────┬──L──────┬──D────┤            ~~~~~~~~│~~~~~~~~~~~
 │ BUNKS  │ LOCKER  │ TOBY'S  │ STAIRS│  down ──►  ~ FLOODED HALL  P ~
 │ T11 H  │ ROOM    │ ROOM  * │ DOWN  │            ~~~D~~~~~~~~~D~~~~~
 │ H(bed) │ N14 H H │ T13 N17 │       │            ~ cable trench tunnel
 └────────┴─────────┴─────────┴───────┘            ~ (revealed on drain)
                                                    D1 ──► D2 ──► D3 ──► X
                                                    slam doors, chase   bulkhead *
```

### 4.5 Chapter 4 — The Transmitter Hall

```
 ┌──────────────────────────────────────────────────────────┐
 │ S * bulkhead        catwalk above (T14) ═══════════════   │
 │                                                          │
 │  [LOW console]      ▓▓ ▓▓ ▓▓ ▓▓      [MID console]       │
 │   N19  R   H        transmitter         T15   R           │
 │                     cabinets  P                           │
 │         P           ▓▓ ▓▓ ▓▓ ▓▓            H(cabinet)     │
 │                                                          │
 │  N18  H(curtain)    [HIGH console] R                 P    │
 │              ┌────────── cage, 3 interlocks ─────────┐    │
 │              │   MAIN BROADCAST CONSOLE  T16 N20  *  │    │
 │              │   master reel      feed deck          │    │
 │              └──────────────────D────────────────────┘    │
 │                              mast door (Ending A)         │
 └──────────────────────────────────────────────────────────┘
```

Each map becomes `src/data/levels/<id>.json`: rooms on the 0.5 m grid, module
placements, prop instances, lights, triggers, navmesh source, hiding spots,
patrol routes, reverb zone and portal definitions.

## 5. Systems

### 5.1 Architecture

- Fixed-timestep simulation at 60 Hz (physics, AI, noise); render interpolates.
- One `EventBus` (typed events). Gameplay never calls UI or audio directly.
- Every system implements `{ init(), update(dt), dispose() }`. A chapter is a
  `Scene` owning its systems, meshes, textures and audio buffers; `dispose()`
  is verified by a leak check in dev builds (renderer.info before/after).
- Data in JSON, validated at load against TypeScript types: levels, triggers,
  sequences, tapes, notes, strings, tuning.

```
 Input ─► PlayerController ─► NoiseSystem ─► Perception ─► EnemyBrain ─► Nav
   │            │                  │                           │
   │            ▼                  ▼                           ▼
   │       Interaction        NoiseIndicator(UI)          Director
   ▼            │                                              │
 TouchUI   Inventory/Puzzles ──► SaveSystem ◄── Checkpoints ◄──┘
                 │
            Sequencer ──► Camera, Subtitles, Audio, Lights
```

### 5.2 Player

As specified: capsule 0.3 m, three speeds, stamina, peek, 2 m interaction ray,
three door modes, four hiding spot types, 6-slot inventory, wind-up flashlight,
recorder, fear value, bloodless grab death with reload under 3 s. All numbers
are in TUNING.md.

### 5.3 Noise

A noise event is `{ position, radius, kind, time }`. Loudness heard by the
Listener = `1 - pathDistance / radius` (clamped), where pathDistance is the
navmesh path length, so walls and closed routes attenuate naturally. Heard
loudness adds to awareness; awareness decays. Thresholds 0.3 / 0.6 / 1.0.

### 5.4 The Listener

States: DORMANT, PATROL, SUSPICIOUS, INVESTIGATE, SEARCH, CHASE, ATTACK,
STAGGERED, LURE. Pure-logic brain (no Three.js imports) so it is unit-testable.
Transitions and timings in TUNING.md. Design: about 2.3 m tall, long forearms
reaching the knee, neck bowed forward so the head hangs and tilts, station
chief's parka and lanyard still on. No eyes shown: a smooth caul of skin and
frost where they were. No gore.

What makes it frightening (as built, 2026-11-20; numbers in `tuning.json` → `listener`):
- **It moves wrong** (`src/ai/ListenerBody.ts`): stop-motion freezes, head rolled past where a neck
  can go, spasms, face to the wall when idle; its head whips round to every new sound ahead of its
  body, and it stops dead for a beat; it lurches forward too fast, then stops short; at full chase
  it drops into a hunched, clawing lope; its chest heaves, and goes still when it holds its breath.
- **It hunts like it means it** (`ListenerBrain.ts`, `main.ts`): having lost you, it may stand where it
  lost you in total silence (no breath, no clicks, no music) for 18-32 s, hearing half as far again;
  after an uneventful visit it may only pretend to leave and come back in at the last place it
  heard you; close behind, it follows you through stairwells, the lift and the bulkhead.
- **Close calls**: at a hiding place it bends right over to the vents, clicking fast; you feel the
  door go and the view trembles. Near it, the torch stutters like the mains lights (gently with
  reduced flashing).
- **The catch**: it lunges, its head rolls over, it shrieks into your face as the view narrows onto
  it, then a hard cut to black and ringing ears.

### 5.5 Director

Tracks a tension value (0–1) from recent chases, proximity and fear. Enforces
relief (60–90 s) after a chase, pulls a patrol closer after 150 s of safety,
never spawns or teleports in view, breaks off from an occupied hiding spot at
20 s. Logs time-with-enemy-on-screen so the 60 percent rule can be measured in
playtests, not guessed.

### 5.6 Sequencer

JSON timelines. Steps: `look`, `moveSpline`, `anim`, `sound`, `fade`,
`subtitle`, `light`, `wait`, `input`, `letterbox`, `timescale`, `event`.
Skippable after first viewing (stored in the save).

```json
{ "id": "ch1_own_voice", "skippable": true, "steps": [
  { "t": 0.0, "do": "input", "mode": "lookOnly" },
  { "t": 0.0, "do": "letterbox", "on": true },
  { "t": 0.2, "do": "sound", "id": "tape_T03", "at": "recorder" },
  { "t": 0.2, "do": "subtitle", "key": "tape.T03.l1", "speaker": "MARA (tape)" },
  { "t": 4.0, "do": "subtitle", "key": "tape.T03.l2", "speaker": "UNKNOWN" },
  { "t": 12.0, "do": "sound", "id": "door_bang_far", "at": "trg_east_door" },
  { "t": 12.4, "do": "look", "target": "trg_east_door", "ease": "outCubic", "dur": 0.6 },
  { "t": 13.2, "do": "subtitle", "key": "mara.ch1.hello", "speaker": "MARA" },
  { "t": 16.0, "do": "letterbox", "on": false },
  { "t": 16.0, "do": "input", "mode": "full" } ] }
```

### 5.7 Puzzles

| Puzzle | Chapter | Readable solution | Hint after 3 min idle |
|---|---|---|---|
| Generator | 1 | T01 says where the fuel is; decal on the tank shows prime then pull | Mara: "Prime it first." + primer highlighted |
| Fuse box | 1 | Diagram inside the door, N05 | Mara reads the ratings aloud, quietly |
| Chief's keypad | 1 | T04 + plaque | Camera glance toward reception |
| Reel order + vault | 2 | N08 logbook, T07–T09 | Logbook page auto-opens to the list |
| Toby's locker | 3 | N13 postcard | Mara: "He always used my birthday." |
| Valve sequence | 3 | Wall diagram, N16, T12 | Next correct pipe glows faintly |
| Frequency tuning | 4 | Scope shows both waveforms, N19 | Dial tick marks appear |

## 6. Rendering and performance plan

- Modular kit on a 0.5 m grid, merged per room into static batches; props
  instanced. Room/portal culling from level JSON. 3 LODs for props over 500
  triangles.
- Baked lightmaps per room. **Blender is not installed on this machine**, so
  the default plan is a build-time baker written in `tools/` (path-traced on
  the GPU via headless browser, output to KTX2). If you install Blender I will
  use a Blender bake script instead; it will look better. See open question 3.
- One dynamic shadow (flashlight, 1024). At most 2 other dynamic lights.
- One merged post pass: bloom, grain, vignette, chromatic aberration (fear),
  LUT, SMAA, plus the signal distortion effect.
- Budgets enforced by `tools/validate-budgets.mjs` (fails the build).

## 7. UX summary

Touch layout, settings, accessibility and menus as specified in the brief.
All strings in `src/data/strings.en.json`. Visual noise indicator: an arc at
screen bottom showing the player's own current noise radius, and (optional,
accessibility) a directional pip for loud world sounds.

## 8. Honest scope and risks

I will build everything in the brief, but these are the places where the
result may fall short, stated now rather than at the end.

| Risk | What it means | Mitigation |
|---|---|---|
| Character art | I cannot hand-sculpt. The Listener and first-person arms will be built procedurally (code-generated meshes, skeleton and keyframed animation). Expect coherent and unsettling in the dark, not AAA anatomy | Design leans on silhouette, darkness, parka cloth; you can swap in an artist's GLB later, same skeleton names |
| "Photoreal-leaning" | Depends on CC0 PBR scans (Poly Haven, ambientCG) plus baked light. Achievable for rooms; hero props will be simpler than film-grade | M2 look-dev gate is where you judge this |
| Voices | Text-to-speech placeholders only, flagged in data | Open question 2 |
| Audio library | Many CC0 sounds needed; some will be synthesised in code (tones, hums, hiss, heartbeat) | Each download batch listed for approval |
| Phone performance | I can measure in desktop Chrome with CPU/GPU throttling and on the Android emulator. I cannot verify 60 fps on a Snapdragon 7 device unless you connect one over USB | I will report exactly what was measured and where |
| APK verification | Android SDK and JDK 21 are present. Install/run test needs an emulator image or your phone | Open question 4 |
| Size of the job | This is many sessions of work. Milestones M1–M8 will each end with a stop | Work lives in one folder with docs kept current |

## 9. Open questions for you (needed before or during the milestone shown)

1. **App name and id** (M8, but good to fix now). Proposal: name "Dead Air",
   id `com.<yourname>.deadair`. Note that "Dead Air" is a common phrase and
   other media use it; say if you want a more distinctive title.
2. **Placeholder voices** (M5). Option A: Windows built-in speech voices, no
   download, robotic. Option B: Piper offline TTS (MIT code; I would list each
   voice model's licence and size for approval), noticeably more natural.
3. **Lightmaps** (M2). Custom baker with no extra install, or you install
   Blender (free, about 350 MB) for better bakes.
4. **Device testing** (M8). Will you connect an Android phone over USB, or
   should I test on the emulator only?
5. **Downloads**. I will ask per batch with file name, source and size. The
   first batch will be npm packages at M1 (three, rapier, postprocessing,
   vite, typescript, vitest, capacitor).
