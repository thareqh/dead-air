import * as THREE from 'three';
import { AiDebugDraw, ListenerBody } from './ai/ListenerBody';
import { Director, ListenerBrain, type BrainWorld } from './ai/ListenerBrain';
import { NavGrid } from './ai/NavGrid';
import { AudioManager, type ReverbZone } from './audio/AudioManager';
import { CreatureVoice } from './audio/CreatureVoice';
import type { EffectName } from './audio/synth';
import type { Surface } from './audio/synth';
import sequencesJson from './data/sequences.json';
import storyJson from './data/story.json';
import voicesJson from './data/voices.json';
import { damp, t, TUNING, type StringKey } from './engine/core';
import { EventBus } from './engine/EventBus';
import { GameLoop } from './engine/GameLoop';
import { Input } from './engine/Input';
import { Physics } from './engine/Physics';
import { GRADE_CH1, PostFX } from './engine/PostFX';
import { QualityManager, type QualityName } from './engine/Quality';
import { Renderer } from './engine/Renderer';
import { freshSave, SaveSystem, type SaveData, type StorageLike } from './engine/SaveSystem';
import type { SettingsData } from './engine/Settings';
import { Settings } from './engine/Settings';
import { DreadDirector } from './gameplay/Dread';
import { Door, HidingSpot, Pickup } from './gameplay/Entities';
import { Fixture } from './gameplay/Fixtures';
import { CloseUp } from './gameplay/CloseUp';
import { Keypad3D } from './gameplay/Keypad3D';
import { FusePanel } from './gameplay/FusePanel';
import { Recorder3D } from './gameplay/Recorder3D';
import { Inspector, makeFuse, makeKey, makePaper, makeTapeBox } from './gameplay/Inspector';
import { Flashlight } from './gameplay/Flashlight';
import { Interaction } from './gameplay/Interaction';
import { Breath, FearSystem, FlashlightCharge, Inventory } from './gameplay/logic';
import { NoiseSystem, type NoiseEvent, type NoiseKind } from './gameplay/NoiseSystem';
import { PlayerController, type Spawn } from './gameplay/PlayerController';
import { Hud, itemLabel } from './ui/Hud';
import { Menus, type ChapterInfo } from './ui/Menus';
import { Cursor } from './ui/Cursor';
import { Overlays, type SubtitleLine } from './ui/Overlays';
import { Cinematic } from './story/Cinematic';
import { makeChapterScript, type ChapterCtx, type ChapterScript, type StoryData } from './story/chapters';
import { Chapter3 } from './story/Chapter3';
import { Chapter4 } from './story/Chapter4';
import { Sequencer, type InputMode, type SequenceDef } from './story/Sequencer';
import { PerfHud } from './ui/PerfHud';
import { TouchControls } from './ui/TouchControls';
import { Atmosphere } from './world/Atmosphere';
import { Dressing } from './world/Dressing';
import { Exterior } from './world/Exterior';
import { Glints } from './gameplay/Glints';
import { BakedRoom, type CheckpointDef, type PickupDef, type RoomDef, type RoomEntities } from './world/BakedRoom';
import { ARRIVAL, FLOORS, LAYOUT, RETURNS, mergeEntities, offsetEntities, worldSpawn, type FloorId } from './world/Building';

const STEP_NOISE: Record<'crouch' | 'walk' | 'sprint', NoiseKind> = { crouch: 'crouchStep', walk: 'walkStep', sprint: 'sprintStep' };

/** localStorage can throw (private mode, blocked storage); fall back to memory for the session. */
function openStorage(): StorageLike {
  try {
    const s = window.localStorage;
    s.getItem('deadair.probe');
    return s;
  } catch {
    const mem = new Map<string, string>();
    return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
  }
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const debug = import.meta.env.DEV || params.has('debug');
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLDivElement;

  const msg = document.createElement('div');
  msg.className = 'overlay-msg';
  msg.textContent = t('hud.loading');
  ui.append(msg);

  const bus = new EventBus();
  const settings = new Settings();
  settings.load();

  const renderer = new Renderer(canvas);
  const gl = renderer.gl;
  gl.info.autoReset = false; // several passes per frame; reset once per frame so the perf HUD counts all of them
  const quality = new QualityManager(renderer, settings, bus);
  const input = new Input(canvas, settings, bus);
  const audio = new AudioManager();
  const creatureVoice = new CreatureVoice(audio);
  const physics = await Physics.create();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050608);
  const camera = new THREE.PerspectiveCamera(TUNING.camera.fov.base, renderer.aspect, TUNING.camera.near, TUNING.camera.far);

  // --- the building: the four floors in one world, joined by the stairwell, the service lift and the
  // cable-tunnel bulkhead (src/world/Building.ts). The floor you start on loads first; the others
  // follow in the background while you play.
  const saves = new SaveSystem(openStorage());
  const LEVEL_FILES = import.meta.glob<{ default: unknown }>('./data/levels/ch*.json');
  const levelBuilt = (id: string): boolean => !!LEVEL_FILES[`./data/levels/${id}.json`];
  const isFloor = (v: unknown): v is FloorId => typeof v === 'string' && (FLOORS as string[]).includes(v);
  /** the save's "chapter": the whole building is one */
  const chapter = 'building';
  const defs = {} as Record<FloorId, RoomDef>;
  await Promise.all(
    FLOORS.map(async (id) => {
      const load = LEVEL_FILES[`./data/levels/${id}.json`];
      if (!load) throw new Error(`Missing level ${id}`);
      defs[id] = (await load()).default as unknown as RoomDef;
    }),
  );
  /** each floor's entities, in building coordinates */
  const floorEnts = {} as Record<FloorId, RoomEntities>;
  for (const id of FLOORS) floorEnts[id] = offsetEntities(defs[id].entities ?? {}, id);
  /** every floor's entities together (named points: the ground floor's win) */
  const ents: RoomEntities = mergeEntities(FLOORS.map((id) => floorEnts[id]));
  Object.assign(ents.points ?? {}, floorEnts.ch1.points ?? {});
  const cpFloor = new Map<string, FloorId>();
  for (const id of FLOORS) for (const c of floorEnts[id].checkpoints ?? []) cpFloor.set(c.id, id);
  /** the floor a checkpoint is on ('arrive:<way>' is the foot of the stairs, lift or bulkhead last come through) */
  const checkpointFloor = (id: string): FloorId | undefined => (id.startsWith('arrive:') ? ARRIVAL[id.slice(7)]?.floor : cpFloor.get(id));
  const bootSave = params.has('new') ? null : saves.load();
  // a save from before the building was one place: Chapter 1's carries straight over; a later
  // chapter's starts again at that floor's door
  const savedHere = bootSave?.status === 'ok' && (bootSave.data.chapter === chapter || bootSave.data.chapter === 'ch1') ? bootSave.data : null;
  const oldFloor = bootSave?.status === 'ok' && !savedHere ? bootSave.data.chapter : null;
  const askFloor = params.get('chapter');
  /** start at this floor's door, with the floors above it done (?chapter=chN, the chapter list, an old save) */
  const startAtFloor: FloorId | null = isFloor(askFloor) && askFloor !== 'ch1' ? askFloor : isFloor(oldFloor) && oldFloor !== 'ch1' ? oldFloor : null;
  const bootFloor: FloorId =
    startAtFloor ?? (savedHere ? (checkpointFloor(savedHere.checkpoint) ?? (isFloor(savedHere.flags.floor) ? savedHere.flags.floor : 'ch1')) : 'ch1');

  interface Floor {
    id: FloorId;
    def: RoomDef;
    room: BakedRoom;
    ents: RoomEntities;
    /** everything of the floor's that is drawn only while you are on it */
    group: THREE.Group;
    atmosphere: Atmosphere;
    exterior: Exterior | null;
    /** the Listener's map of the floor */
    grid: NavGrid | null;
    script: ChapterScript | null;
    /** the floor script's glow: a stand-in, copied into the shared script light while you are on the floor */
    glow: THREE.PointLight | null;
    probe: THREE.Vector3;
    probeBaked: boolean;
  }
  const floors: Partial<Record<FloorId, Floor>> = {};
  let currentFloor: FloorId = bootFloor;
  const aniso = gl.capabilities.getMaxAnisotropy();
  /** one fog, recoloured for each floor */
  const fog = new THREE.FogExp2('#04060a', 0.06);
  const background = new THREE.Color(0x050608);
  // the real-time lights: a floor's two lamps, moved to whichever floor you are on, and two for the
  // floors' scripts. All made now and never hidden: the number of lights must not change mid-game
  // (that recompiles every material).
  const dynPool = [new THREE.PointLight('#ff2a12', 0, 6, 2), new THREE.PointLight('#ff2a12', 0, 6, 2)];
  // one light for the floor scripts' glows (the archive's reader lamp, the hall's scopes): only the
  // floor you are on is drawn, so they share it (each script gets a stand-in, copied in every frame)
  const scriptLight = new THREE.PointLight('#ffffff', 0, 1, 2);
  // added first, so these three are the scene's first point lights: the baked rooms light
  // themselves from those only (BakedRoom ROOM_POINT_LIGHTS), and skip the helper lights by the camera
  scene.add(...dynPool, scriptLight);
  /** Load a floor's baked rooms and its air, hidden (its doors and things come from populateFloor). */
  const loadFloorAssets = async (id: FloorId): Promise<Floor> => {
    const def = defs[id];
    const [ox, oy, oz] = LAYOUT[id];
    const offset = new THREE.Vector3(ox, oy, oz);
    const group = new THREE.Group();
    group.name = `floor:${id}`;
    group.visible = false;
    scene.add(group);
    const room = await BakedRoom.load(def, scene, physics, aniso, { offset, pooledLights: true });
    group.add(room.group);
    const atmos = new Atmosphere(def.fx, scene);
    atmos.group.position.copy(offset);
    group.add(atmos.group);
    let ext: Exterior | null = null;
    if (def.fx.exterior) {
      ext = new Exterior(scene, def.fx.exterior);
      ext.group.position.copy(offset);
      group.add(ext.group);
    }
    scene.fog = fog; // (the atmosphere brings its own; the one fog is kept and recoloured)
    scene.background = background;
    const p = def.fx.probe ?? [0, 1.5, 0];
    return { id, def, room, ents: floorEnts[id], group, atmosphere: atmos, exterior: ext, grid: null, script: null, glow: null, probe: new THREE.Vector3(p[0], p[1], p[2]).add(offset), probeBaked: false };
  };
  const floorWait = new Map<FloorId, { promise: Promise<Floor>; resolve: (f: Floor) => void; reject: (e: unknown) => void }>();
  for (const id of FLOORS) {
    let resolve: (f: Floor) => void = () => undefined;
    let reject: (e: unknown) => void = () => undefined;
    const promise = new Promise<Floor>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    promise.catch(() => undefined); // (reported where it is waited for)
    floorWait.set(id, { promise, resolve, reject });
  }
  const floorQueue: FloorId[] = [];
  let floorLoading = false;
  const pumpFloors = (): void => {
    if (floorLoading) return;
    const id = floorQueue.shift();
    if (!id) return;
    const w = floorWait.get(id);
    if (floors[id] || !w) {
      pumpFloors();
      return;
    }
    floorLoading = true;
    void (async () => {
      try {
        const f = await loadFloorAssets(id);
        await populateFloor(f);
        floors[id] = f;
        w.resolve(f);
      } catch (err) {
        console.error(`Floor ${id} failed to load`, err);
        w.reject(err);
      }
      floorLoading = false;
      pumpFloors();
    })();
  };
  /** Load this floor next. */
  const ensureFloor = (id: FloorId): Promise<Floor> => {
    if (!floors[id]) {
      const i = floorQueue.indexOf(id);
      if (i >= 0) floorQueue.splice(i, 1);
      floorQueue.unshift(id);
      pumpFloors();
    }
    return floorWait.get(id)?.promise ?? Promise.reject(new Error(id));
  };
  /** Load this floor when the ones before it are done. */
  const queueFloor = (id: FloorId): void => {
    if (!floors[id] && !floorQueue.includes(id)) floorQueue.push(id);
    pumpFloors();
  };
  /**
   * The floors above and below this one load in the background, so going through is quick. (Only
   * those: a phone has no room for the whole building at once until you have walked it.)
   */
  const preloadAround = (id: FloorId): void => {
    const i = FLOORS.indexOf(id);
    for (const n of [FLOORS[i + 1], FLOORS[i - 1]]) if (n) queueFloor(n);
  };

  const spawn: Spawn = worldSpawn('ch1', defs.ch1.spawn);
  let atmosphere: Atmosphere | null = null;
  let exterior: Exterior | null = null;
  let surface: Surface = 'concrete';
  let levelSurface: Surface = 'concrete';
  const sky = (defs.ch1.fx.skyCard ?? defs.ch1.fx.skyCards?.[0])?.c;
  const windAt: { x: number; y: number; z: number } | null = sky ? { x: sky[0] ?? 0, y: sky[1] ?? 0, z: sky[2] ?? 0 } : null;
  /** the room of the floor you are on */
  let baked: BakedRoom | null = null;
  let baseExposure = defs[bootFloor].fx.exposure;
  gl.toneMappingExposure = baseExposure;
  scene.fog = fog;
  scene.background = background;

  const player = new PlayerController(physics, input, camera, settings, bus, spawn);
  const flashlight = new Flashlight(scene, camera);
  const post = new PostFX(renderer, scene, camera, GRADE_CH1);

  // --- gameplay systems ---
  const noise = new NoiseSystem();
  const inventory = new Inventory();
  const charge = new FlashlightCharge();
  const fear = new FearSystem();
  const breath = new Breath();
  const interaction = new Interaction(camera, input, physics);
  /** leaning in to a thing and working its own buttons (keypads, the reel reader, the consoles) */
  const closeUp = new CloseUp(camera, canvas, scene);
  /** the cassette recorder in her left hand: the carrier meter, and the tapes she plays */
  const recorder = new Recorder3D(scene, camera);
  const recorderReady = recorder.load(`${import.meta.env.BASE_URL}assets/models/portable_cassette_player/portable_cassette_player.gltf`);
  const hud = new Hud(ui);
  const collected = { tapes: [] as string[], notes: [] as string[] };
  const overlays = new Overlays(ui);
  const story = storyJson;
  const FLAG_DEFAULTS: Record<string, boolean | number | string> = { power: false, chiefOpen: false, done: false, firstHunt: false, 'visited:ch1': true };
  /** the floors' own scripts (B1 down; the ground floor's story is scripted in this file) */
  const scripts = (): ChapterScript[] =>
    FLOORS.flatMap((id) => {
      const sc = floors[id]?.script;
      return sc ? [sc] : [];
    });
  const flags: Record<string, boolean | number | string> = { ...FLAG_DEFAULTS };
  const fixtures: Fixture[] = [];
  const keypadOf = new Map<string, { setLed(c: number): void }>();
  /**
   * A wall keypad: a real one you lean in to and press. Right code: the lamp goes green, the lock
   * clunks, and the view steps back by itself.
   */
  const makeKeypad = (o: { id: string; at: number[]; yawDeg: number; code: string; enabled: () => boolean; onOpen: () => void }): { setLed(c: number): void } => {
    const [x = 0, y = 0, z = 0] = o.at;
    const pad = new Keypad3D(scene, o.at, o.yawDeg, o.code, (kind) => {
      if (kind === 'key') audio.playEffect('tick', x, y, z, 0.5);
      else if (kind === 'ok') audio.playEffect('switch', x, y, z, 1.1);
      else audio.playEffect('static', x, y, z, 0.35);
    });
    const f = new Fixture(scene, {
      id: o.id,
      at: o.at,
      radius: 0.24,
      prompt: () => 'prompt.keypad',
      enabled: o.enabled,
      onTap: () =>
        closeUp.enter(
          pad.shot((ok) => {
            if (!ok) return;
            noise.emit('pickup', x, y, z);
            window.setTimeout(() => {
              o.onOpen();
              closeUp.exit();
            }, 700);
          }),
        ),
    }).addMarker([0.12, 0.2, 0.03]);
    f.group.rotation.y = (o.yawDeg * Math.PI) / 180;
    fixtures.push(f);
    interaction.add(f);
    return pad;
  };
  const FB = ents.fuseBox;
  const fuseCount = (): number => (FB ? FB.needs.filter((n) => inventory.has(n) || flags[`fuse:${n}`] === true).length : 0);

  interface VoiceClip { duration: number; lines: Array<{ speaker: string; text: string; start: number; end: number }> }
  const voiceManifest: Record<string, VoiceClip> = await fetch(`${import.meta.env.BASE_URL}assets/audio/voice/manifest.json`)
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, VoiceClip>>) : {}))
    .catch(() => ({}));
  /** Subtitle lines timed to a voice clip. */
  const timedLines = (clip: VoiceClip): SubtitleLine[] => {
    let at = 0;
    return clip.lines.map((l) => {
      const line = { speaker: l.speaker, text: l.text, delay: Math.max(0, l.start - at), seconds: l.end - l.start + 0.35 };
      at = l.end + 0.35;
      return line;
    });
  };

  /** Play a collected tape through the recorder: the (placeholder) voices, with subtitles. */
  const playTape = (id: string, onEnd?: () => void): void => {
    const tape = (story.tapes as Record<string, { title: string; lines: Array<{ speaker: string; text: string; seconds: number }> }>)[id];
    if (!tape) return;
    hud.toast(`${t('hud.tape')} ${tape.title}`, 3.5);
    const clip = voiceManifest[`tape_${id}`];
    if (clip) {
      audio.playVoice(`tape_${id}`, undefined, 0.9);
      overlays.playTape(timedLines(clip), onEnd);
    } else overlays.playTape(tape.lines, onEnd);
    audio.playFlat('static', 0.3);
    noise.emit('tape', player.position.x, player.position.y, player.position.z);
  };

  const inspector = new Inspector(scene, camera);
  const texLoader = new THREE.TextureLoader();
  const paperTex = async (name: string): Promise<THREE.Texture | null> =>
    texLoader.loadAsync(`${import.meta.env.BASE_URL}assets/textures/paper/${name}.jpg`).catch(() => null);
  const paperTextures = new Map<string, THREE.Texture | null>();
  /** the printed label a pickup carries: tape box lids, key tags, fuse bands */
  const labelOf = (pk: PickupDef): string =>
    pk.shape === 'tape' ? `tape_${pk.item.split(':')[1] ?? ''}` : pk.shape === 'key' ? `key_${pk.item.split(':')[1] ?? ''}` : `fuse_${pk.item.replace(/\D/g, '')}`;
  const doors: Door[] = [];
  /** Chapter 1's open fuse panel (kept in step with the flags after a load) */
  let fusePanel: FusePanel | null = null;
  /** radios that are playing: seconds of battery left */
  const radios = new Map<string, { left: number; tick: number; at: number[] }>();
  const pickups: Pickup[] = [];
  /** a glint on fuses and tapes when the torch crosses them */
  const glints = new Glints(scene);
  const spots: HidingSpot[] = [];
  const checkpoints: CheckpointDef[] = ents.checkpoints ?? [];
  let checkpoint = floorEnts.ch1.checkpoints?.[0]?.id ?? 'start';
  let playSeconds = 0;
  /** the floor each door is on (a locked door is a wall on that floor's map) */
  const doorFloor = new Map<string, Floor>();
  /** what the save says about floors that had not loaded when it was read */
  let carried: { pickedUp: string[]; doors: Record<string, boolean> } = { pickedUp: [], doors: {} };
  /** the boot is over: a floor that loads from now on takes its state from the save at once */
  let booted = false;
  /** the way on down from each floor */
  const EXIT_OF: Partial<Record<FloorId, [string, 'stairs' | 'lift' | 'bulkhead']>> = { ch2: ['liftDown', 'lift'], ch3: ['hallIn', 'bulkhead'] };
  /**
   * Things just added to the scene belong to floor `fl` and are drawn only while you are on it.
   * Lights stay where they are: a light is never hidden (that recompiles every material).
   */
  const adopt = (fl: Floor, before: Set<THREE.Object3D>): void => {
    for (const o of [...scene.children]) {
      if (before.has(o)) continue;
      let lit = false;
      o.traverse((x) => {
        if ((x as THREE.Light).isLight) lit = true;
      });
      if (!lit) fl.group.add(o);
    }
  };

  /** A floor's doors, things to take, hiding places, notes and devices, and the Listener's map of it. */
  const populateFloor = async (fl: Floor): Promise<void> => {
    const E = fl.ents;
    const room = fl.room;
    const names = [...(E.readables ?? []).map((r) => r.id), ...(E.pickups ?? []).map((pk) => labelOf(pk))];
    await Promise.all(names.map(async (n) => paperTextures.set(n, await paperTex(n))));
    const L = E.listener;
    if (L) {
      const [ox, oy, oz] = LAYOUT[fl.id];
      const solids = fl.def.prims
        .filter((pr) => pr.collide && pr.t === 'box')
        .map((pr) => ({ p: [(pr.p[0] ?? 0) + ox, (pr.p[1] ?? 0) + oy, (pr.p[2] ?? 0) + oz], s: pr.s ?? [0, 0, 0], yaw: pr.yaw }));
      fl.grid = new NavGrid(L.nav, TUNING.nav.cell, solids, TUNING.nav.agentRadius);
    }
    const before = new Set(scene.children);
    const floorDoors: Door[] = [];
    const floorPickups: Pickup[] = [];
    const wood = room.dynamicMaterial('wood');
    const metal = room.dynamicMaterial('brass');
    const ceramic = room.dynamicMaterial('cream');
    const card = room.dynamicMaterial('cardboard');
    for (const d of E.doors ?? []) {
      const door = new Door(d, scene, physics, wood, metal, noise, audio);
      doors.push(door);
      floorDoors.push(door);
      doorFloor.set(d.id, fl);
      interaction.add(door);
    }
    for (const p of E.pickups ?? []) {
      const labelTex = paperTextures.get(labelOf(p)) ?? null;
      const visual =
        p.shape === 'key'
          ? makeKey(labelTex, metal, room.dynamicMaterial('paper'))
          : labelTex
            ? p.shape === 'tape'
              ? makeTapeBox(labelTex, card, room.dynamicMaterial('black'))
              : makeFuse(labelTex, metal)
            : undefined;
      const pickup = new Pickup(p, scene, p.shape === 'tape' ? card : ceramic, metal, (pk) => {
        if (scripts().some((sc) => sc.onTake?.(pk.item) === true)) {
          // the floor's script dealt with it
        } else if (pk.item.startsWith('tape:')) {
          const id = pk.item.slice(5);
          collected.tapes.push(id);
          if (id === 'T03' && !sequencer.playing) {
            flags.ownVoice = true;
            sequencer.play('ch1_own_voice', () => {
              // the tape was loud: if it is away, it comes back for it now
              if (brain && brain.state === 'DORMANT' && flags.walkpast === 'done') director.awayTimer = Math.min(director.awayTimer, 4);
              else if (brain && brain.state !== 'DORMANT') {
                const at = ents.points?.chiefDoorway;
                if (at) brain.lastHeard = { x: at[0] ?? 0, z: (at[2] ?? 0) + 0.4 };
                brain.awareness = Math.max(brain.awareness, 0.7);
              }
            });
          }
          else playTape(id);
        }
        else if (!inventory.add(pk.item)) {
          hud.toast(t('hud.inventoryFull'));
          return false;
        }
        noise.emit('pickup', pk.position.x, pk.position.y, pk.position.z);
        audio.playEffect('pickup', pk.position.x, pk.position.y, pk.position.z, 0.6);
        // turn it over in the hand for a moment before it goes in the pocket
        if (!inspector.open) inspector.inspect(pk.cloneVisual(), 'show', () => undefined, 1.7);
        hud.toast(`${t('hud.took')} ${itemLabel(pk.item)}`);
        hud.setInventory(inventory.slots);
        syncWorld(false); // a key opens its door
        return true;
      }, visual);
      pickups.push(pickup);
      floorPickups.push(pickup);
      interaction.add(pickup);
      glints.add(pickup);
    }
    for (const h of E.hidingSpots ?? []) {
      const spot = new HidingSpot(h, player, camera, noise, audio);
      spots.push(spot);
      interaction.add(spot);
    }
    const paper = room.dynamicMaterial('paper');
    for (const r of E.readables ?? []) {
      const note = (story.notes as Record<string, { title: string; body: string }>)[r.id];
      const tex = paperTextures.get(r.id) ?? null;
      const w = r.size[0] ?? 0.2;
      const hgt = r.size[1] ?? 0.3;
      let sheet: THREE.Object3D | null = null;
      if (tex && r.wall && r.kind !== 'plaque') {
        // a paper sheet pinned to the wall (faces +x, turned by yawDeg)
        tex.colorSpace = THREE.SRGBColorSpace;
        const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 });
        const sheetMesh = new THREE.Mesh(new THREE.BoxGeometry(0.003, hgt, w), [face, paper, paper, paper, paper, paper]);
        sheetMesh.position.x = 0.003;
        const holder = new THREE.Group();
        holder.add(sheetMesh);
        holder.rotation.y = ((r.yawDeg ?? 0) * Math.PI) / 180;
        sheet = holder;
      } else if (tex && r.wall) {
        // engraved brass, screwed to the wall (faces +x)
        tex.colorSpace = THREE.SRGBColorSpace;
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.006, hgt, w), [paper, paper, paper, paper, paper, paper]);
        const face = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.45, roughness: 0.55 });
        (plate.material as THREE.Material[])[0] = face;
        plate.position.x = 0.004;
        sheet = plate;
      } else if (tex) {
        const p3 = makePaper(tex, w, hgt, r.id.charCodeAt(2), 1);
        const holder = new THREE.Group();
        p3.rotation.x = -Math.PI / 2; // lying on its back, text up
        holder.add(p3);
        holder.rotation.y = ((r.yawDeg ?? 0) * Math.PI) / 180;
        holder.userData.size = [w, hgt];
        sheet = holder;
      }
      const readNote = (): void => {
        if (!note) return;
        if (!collected.notes.includes(r.id)) collected.notes.push(r.id);
        for (const sc of scripts()) sc.onRead?.(r.id);
        if (!sheet) {
          overlays.showNote(note.title, note.body);
          return;
        }
        audio.playEffect('pickup', r.at[0] ?? 0, r.at[1] ?? 0, r.at[2] ?? 0, 0.35);
        if (r.wall) {
          // lean in to the plaque: the view narrows and turns to it
          readingWall = { at: r.at, title: note.title, body: note.body };
          return;
        }
        // lift a copy of the page to the eyes; the original disappears from the desk meanwhile
        const lifted = (sheet.children[0] as THREE.Object3D).clone();
        sheet.updateMatrixWorld(true);
        (sheet.children[0] as THREE.Object3D).matrixWorld.decompose(lifted.position, lifted.quaternion, lifted.scale);
        lifted.userData.size = [w, hgt];
        // held up, the page should face the eyes: undo the lying-flat turn
        lifted.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
        sheet.visible = false;
        inspector.inspect(lifted, 'read', () => {
          if (sheet) sheet.visible = true;
        });
        readingNote = { title: note.title, body: note.body };
      };
      const f = new Fixture(scene, {
        id: r.id,
        at: r.at,
        radius: r.kind === 'plaque' ? 0.4 : 0.26,
        prompt: () => 'prompt.read',
        onTap: readNote,
      });
      if (sheet && r.wall) f.addObject(sheet, [0.03, hgt, w], r.kind === 'plaque' ? 0 : (r.yawDeg ?? 0));
      else if (sheet) f.addObject(sheet, [w, 0.012, hgt], r.yawDeg ?? 0);
      else if (r.wall) f.addMarker([0.03, hgt, w]);
      else f.addPaper(r.size, r.yawDeg ?? 0, paper);
      fixtures.push(f);
      interaction.add(f);
    }
    for (const k of E.keypads ?? []) {
      const target = doors.find((d) => d.id === k.unlocks);
      const pad = makeKeypad({
        id: k.id,
        at: k.at,
        yawDeg: k.yawDeg ?? 0,
        code: k.code,
        enabled: () => !!target?.locked,
        onOpen: () => {
          if (k.unlocks === 'door_chief') flags.chiefOpen = true;
          flags[`open:${k.unlocks}`] = true;
          syncWorld();
          hud.toast(t('hud.unlocked'));
          for (const sc of scripts()) sc.onKeypad?.(k.id);
        },
      });
      keypadOf.set(k.unlocks, pad);
    }
    if (FB && E.fuseBox) {
      // the open panel: three carriers for three circuits; seat each fuse you carry in the right one
      const [fx = 0, fy = 0, fz = 0] = FB.at;
      const panel = new FusePanel(
        scene,
        FB.at,
        Object.fromEntries(FB.needs.map((n) => [n, paperTextures.get(`fuse_${n.replace(/\D/g, '')}`) ?? null])),
        room.dynamicMaterial('brass'),
        {
          has: (n) => inventory.has(n),
          isSeated: (n) => flags[`fuse:${n}`] === true,
          seat: (n) => {
            inventory.remove(n);
            flags[`fuse:${n}`] = true;
            hud.setInventory(inventory.slots);
            noise.emit('pickup', fx, fy, fz);
            if (FB.needs.every((x) => flags[`fuse:${x}`] === true)) {
              window.setTimeout(() => {
                closeUp.exit();
                powerOn();
              }, 700);
            }
          },
          wrong: () => {
            // the wrong rating arcs and spits the fuse back
            audio.playEffect('static', fx, fy, fz, 0.9);
            audio.playEffect('switch', fx, fy, fz, 1.2);
            noise.emit('doorNormal', fx, fy, fz);
            hud.toast(t('hud.fuseWrong'), 4);
          },
          sound: (kind) => audio.playEffect(kind === 'seat' ? 'switch' : 'tick', fx, fy, fz, kind === 'seat' ? 1 : 0.5),
        },
      );
      fusePanel = panel;
      const f = new Fixture(scene, {
        id: FB.id,
        at: FB.at,
        radius: 0.45,
        prompt: () => (FB.needs.some((n) => inventory.has(n)) ? 'prompt.fuseboxFit' : 'prompt.fusebox'),
        enabled: () => flags.power !== true,
        onTap: () => {
          if (!FB.needs.some((n) => inventory.has(n))) {
            const placed = FB.needs.filter((n) => flags[`fuse:${n}`] === true).length;
            hud.toast(placed === 0 ? t('hud.needFuses') : `${t('hud.fusesFitted')} ${placed}/${FB.needs.length}`);
            return;
          }
          closeUp.enter(panel.shot(() => undefined));
        },
      }).addMarker([0.5, 0.55, 0.2]);
      fixtures.push(f);
      interaction.add(f);
    }
    for (const d of floorDoors) {
      const def = (E.doors ?? []).find((x) => x.id === d.id);
      d.onLocked = () => hud.toast(t(d.id === FB?.unlocks ? 'hud.maglock' : ((def?.lockedText ?? 'hud.locked') as StringKey)));
      // the stairwell down, once the power is on; and each floor's own way on down
      if (d.id === FB?.unlocks) d.onUse = () => (flags.power === true ? (void travel('stairsDown', 'stairs'), true) : false);
      else if (def?.exit) {
        const ex = EXIT_OF[fl.id];
        d.onUse = () => {
          if (ex) void travel(ex[0], ex[1]);
          return true;
        };
      }
    }
    // wall radios: switch one on in a room you are leaving, and it goes to the noise
    for (const r of E.radios ?? []) {
      const f = new Fixture(scene, {
        id: r.id,
        at: r.at,
        radius: 0.35,
        prompt: () => (radios.has(r.id) ? 'prompt.radioOff' : 'prompt.radio'),
        enabled: () => flags[`dead:${r.id}`] !== true,
        onTap: () => {
          if (radios.has(r.id)) radios.delete(r.id);
          else radios.set(r.id, { left: TUNING.radio.seconds, tick: 0, at: r.at });
          audio.playEffect('switch', r.at[0] ?? 0, r.at[1] ?? 0, r.at[2] ?? 0, 0.8);
        },
      }).addMarker([0.42, 0.3, 0.3]);
      fixtures.push(f);
      interaction.add(f);
    }
    // the ways back up
    for (const r of RETURNS) {
      if (r.floor !== fl.id) continue;
      const [ox, oy, oz] = LAYOUT[fl.id];
      const back = new Fixture(scene, {
        id: r.id,
        at: [(r.at[0] ?? 0) + ox, (r.at[1] ?? 0) + oy, (r.at[2] ?? 0) + oz],
        radius: 0.55,
        prompt: () => (r.kind === 'stairs' ? 'prompt.upstairs' : r.kind === 'lift' ? 'prompt.liftUp' : 'prompt.bulkheadBack'),
        onTap: () => void travel(r.to, r.kind),
      }).addMarker([0.3, 0.7, 0.7]);
      fixtures.push(back);
      interaction.add(back);
    }
    // door plates, the evacuation plan and the writing on the walls
    const dressing = new Dressing(scene);
    adopt(fl, before);
    if (E.dressing) await dressing.build(E.dressing, () => room.dynamicMaterial('paper'));
    if (booted) {
      attachScript(fl);
      for (const p of floorPickups) p.setTaken(carried.pickedUp.includes(p.id));
      for (const d of floorDoors) d.setOpen(carried.doors[d.id] ?? false);
      syncWorld(false);
    }
  };
  // the floor you start on, now (the rest follow once you are playing)
  const bootF = await ensureFloor(bootFloor);
  baked = bootF.room;
  const dread: DreadDirector | null = new DreadDirector(audio, player, camera, physics, scene, bootF.ents, bus);
  // her name, in her brother's voice: subtitled, but not named
  bus.on('dread:event', ({ kind }) => {
    if (kind === 'name') overlays.speak('?', 'Mara?', 2.2);
  });

  // --- the Listener: one creature, on whichever floor you are on (close behind, it follows you down)
  let brain: ListenerBrain | null = null;
  let body: ListenerBody | null = null;
  /** the map of the floor you are on */
  let grid: NavGrid | null = bootF.grid;
  const director = new Director();
  const pendingNoise: NoiseEvent[] = [];
  const aiDebug = new AiDebugDraw(scene);
  /** what it knows of the floor it is on (applyFloor swaps it) */
  const brainWorld: BrainWorld = {
    pathDistance: (ax, az, bx, bz) => (grid ? grid.pathDistance(ax, az, bx, bz) : Math.hypot(bx - ax, bz - az)),
    patrol: [],
    hidingSpots: [],
    random: Math.random,
  };
  if (grid && !params.has('noai')) {
    brain = new ListenerBrain(brainWorld, TUNING.difficulty[settings.data.difficulty]);
    // grey, bloodless skin baked in Blender (mottling, veins, grime, wet patches); lit by the torch
    // and a little ambient. The maps use the glTF UV convention, so they are not flipped.
    const skin = bootF.room.dynamicMaterial('cream');
    const texLoader = new THREE.TextureLoader();
    const skinMap = (name: string, srgb: boolean): Promise<THREE.Texture | null> =>
      texLoader.loadAsync(`/assets/models/listener/${name}.jpg`).then(
        (t) => {
          t.flipY = false;
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = 4;
          return t;
        },
        () => null,
      );
    const [albedo, normal, rough] = await Promise.all([skinMap('listener_albedo', true), skinMap('listener_normal', false), skinMap('listener_rough', false)]);
    skin.map = albedo;
    skin.normalMap = normal;
    skin.normalScale.set(1, 1);
    skin.roughnessMap = rough;
    skin.aoMap = null;
    skin.metalnessMap = null;
    skin.roughness = albedo ? 1 : 0.72;
    skin.metalness = 0;
    skin.color.set(albedo ? '#383838' : '#1b1e21');
    skin.side = THREE.DoubleSide; // the inside of the gaping mouth faces away from the camera
    skin.shadowSide = THREE.DoubleSide;
    skin.needsUpdate = true;
    body = await ListenerBody.load(scene, grid, skin, audio);
    dread?.setFigureModel(body.makeFigure());
    noise.onEmit = (e) => {
      if (Math.abs(e.y - LAYOUT[currentFloor][1]) > 3) return; // another floor: it cannot hear through the slab
      const quiet = (floors[currentFloor]?.ents.quietZones ?? []).find((q) => e.x >= (q.min[0] ?? 0) && e.x <= (q.max[0] ?? 0) && e.z >= (q.min[1] ?? 0) && e.z <= (q.max[1] ?? 0));
      if (quiet && (doors.find((d) => d.id === quiet.door)?.openness ?? 0) < 0.05) return;
      pendingNoise.push(e);
      if (e.kind === 'doorSlam') buzz(70);
      // a door slammed into it knocks it back
      if (e.kind === 'doorSlam' && body?.active && brain && Math.hypot(e.x - body.position.x, e.z - body.position.z) < TUNING.listener.staggerDoorDistance) brain.stagger();
    };
  }
  /** Make locks, lights and the Listener's map agree with the story flags (after an action or a load). */
  const syncWorld = (withLights = true): void => {
    for (const d of doors) {
      const def = (ents.doors ?? []).find((x) => x.id === d.id);
      if (!def) continue;
      if (def.locked) {
        d.locked =
          d.id === FB?.unlocks
            ? flags.power !== true
            : def.key
              ? !inventory.has(def.key) && flags[`open:${d.id}`] !== true
              : def.flag
                ? flags[def.flag] !== true
                : flags[`open:${d.id}`] !== true && !(d.id === 'door_chief' && flags.chiefOpen === true);
      }
      keypadOf.get(d.id)?.setLed(d.locked ? 0xff3020 : 0x30ff60);
      // a locked door is a wall to the Listener
      const hx = def.hinge[0] ?? 0;
      const hz = def.hinge[2] ?? 0;
      const g = doorFloor.get(d.id)?.grid;
      if (def.baseYawDeg) g?.setRegion(hx - 0.4, hx + 0.4, hz - def.width - 0.05, hz + 0.05, d.locked);
      else g?.setRegion(hx - 0.05, hx + def.width + 0.05, hz - 0.4, hz + 0.4, d.locked);
    }
    fusePanel?.sync();
    if (withLights) floors.ch1?.room.setPower(flags.power === true && flags.lightsOut !== true);
  };

  /** The third fuse goes in: the lights come up, the stairwell lock drops, and something hears it. */
  const powerOn = (): void => {
    flags.power = true;
    syncWorld();
    if (!sequencer.playing) sequencer.play('ch1_power');
    hud.toast(t('hud.powerOn'), 4);
    if (dread) dread.shock = 0.7;
    director.awayTimer = 5;
    saveNow();
  };

  let ended = false;
  /** The end of the story: a card, then the title. */
  const endChapter = (card?: { title: string; sub: string }): void => {
    if (ended) return;
    ended = true;
    flags.done = true;
    completedChapters.add(currentFloor);
    saveNow();
    brain?.reset();
    body?.setActive(false);
    player.controlLocked = true;
    interaction.active = false;
    overlays.stopTape();
    overlays.setObjective('');
    overlays.showCard(card?.title ?? t('card.ch1'), card?.sub ?? t('card.ch1sub'));
    window.setTimeout(() => {
      overlays.hideCard();
      quitToTitle();
    }, 8000);
  };

  /** where it comes in and goes out on the floor you are on (applyFloor sets it) */
  let listenerSpawn = { x: 0, z: 0 };
  /** it can come in by the service door (west) or up the stairs (east) */
  const listenerEntrances = (): Array<{ x: number; z: number }> => {
    const LD = floors[currentFloor]?.ents.listener;
    if (LD?.entrances?.length) return LD.entrances.map((e) => ({ x: e[0] ?? 0, z: e[1] ?? 0 }));
    const east = floors[currentFloor]?.ents.points?.corridorEast;
    return [listenerSpawn, ...(east ? [{ x: (east[0] ?? 10.3) - 0.4, z: east[2] ?? 0 }] : [])];
  };
  const spawnView = new THREE.Vector3();
  /** True if the player could see the spot where it would appear: it never spawns in view. */
  const spawnInView = (at: { x: number; z: number } = listenerSpawn): boolean => {
    spawnView.set(at.x, 1.6, at.z).sub(camera.position);
    const dist = spawnView.length();
    if (dist < TUNING.director.minSpawnDistance) return true;
    spawnView.multiplyScalar(1 / dist);
    camera.getWorldDirection(forward);
    if (spawnView.dot(forward) < 0.2) return false;
    const hit = physics.castRay(camera.position, spawnView, dist);
    return hit === null || hit > dist - 0.5;
  };
  /** a noise it should go to as soon as it can come in unseen */
  let pendingHunt: { x: number; z: number; awareness: number } | null = null;
  /** Bring it in by the entrance furthest from the player that the player cannot see. */
  const spawnListener = (): boolean => {
    if (!body || !brain) return false;
    const pp = player.position;
    const entrance = listenerEntrances()
      .filter((e) => !spawnInView(e))
      .sort((a, b) => Math.hypot(b.x - pp.x, b.z - pp.z) - Math.hypot(a.x - pp.x, a.z - pp.z))[0];
    if (!entrance) return false;
    const aim = floors[currentFloor]?.ents.listener?.patrol[0] ?? [0, 0];
    body.setActive(true, entrance, Math.atan2(-((aim[0] ?? 0) - entrance.x), -((aim[1] ?? 0) - entrance.z)));
    brain.wake();
    if (pendingHunt) {
      brain.lastHeard = { x: pendingHunt.x, z: pendingHunt.z };
      brain.sinceHeard = 0;
      brain.awareness = Math.max(brain.awareness, pendingHunt.awareness);
      pendingHunt = null;
    }
    return true;
  };
  /** Something loud happened at (x, z): it comes. */
  const huntTo = (x: number, z: number, awareness: number): void => {
    if (!body || !brain) return;
    if (!body.active) {
      pendingHunt = { x, z, awareness };
      if (!spawnListener()) director.awayTimer = Math.min(director.awayTimer, 2);
      return;
    }
    brain.lastHeard = { x, z };
    brain.sinceHeard = 0;
    brain.awareness = Math.max(brain.awareness, awareness);
  };
  let dying = 0; // seconds into the grab; 0 = alive
  /** the grab has cut to black */
  let deathCut = false;
  /** when it was last chasing (play seconds): it only pretends to leave when things have been quiet */
  let lastChaseAt = -999;
  /** it is bent over the place you are hiding in */
  let closeCall = false;
  let closeShake = 0;
  let nearClock = 0;
  let doorWait = 0;
  let fade = 0;
  let fadeTarget = 0;
  let fadeRate = 10;
  let timeTarget = 1;
  let timeRate = 4;
  /** a cinematic is steering the Listener: the director keeps out */
  let scripted = false;
  let seqInput: InputMode = 'full';
  let lookAnim: { target: string; t: number; dur: number; fromYaw: number; fromPitch: number } | null = null;
  const pointV = new THREE.Vector3();
  /** the switchboard doorway, where the thing stands in the opening's 1987 shot */
  let cineDoor: THREE.Vector3 | null = null;
  const resolvePoint = (name: string, out: THREE.Vector3): THREE.Vector3 | null => {
    if (name === 'cineDoor') return cineDoor ? out.copy(cineDoor).setY(1.6) : null;
    if (name === 'listenerHead') return body?.active ? body.headPosition(out) : null;
    if (name === 'player') return out.copy(camera.position);
    if (name === '__wall' && readingWall) return out.set(readingWall.at[0] ?? 0, readingWall.at[1] ?? 0, readingWall.at[2] ?? 0);
    const pt = floors[currentFloor]?.ents.points?.[name] ?? ents.points?.[name];
    return pt ? out.set(pt[0] ?? 0, pt[1] ?? 0, pt[2] ?? 0) : null;
  };

  /** Scripted story events that sequences call by name. */
  const storyEvent = (name: string, arg?: string | number): void => {
    switch (name) {
      case 'titleCard':
        overlays.flashTitle(3.4);
        break;
      case 'shot':
        cinematic.play(String(arg));
        break;
      case 'caption': {
        // "seconds|line|line": a line starting with ^ is set small (places and dates)
        const [secs, ...lines] = String(arg).split('|');
        overlays.caption(lines, Number(secs) || 4);
        break;
      }
      case 'line': {
        // a voice clip with its subtitles, timed from the voice manifest
        const id = String(arg);
        audio.playVoice(id);
        const clip = voiceManifest[id];
        if (clip) overlays.playTape(timedLines(clip));
        break;
      }
      case 'torchDies':
        cinematic.torchDies();
        break;
      case 'headlightsOff':
        cinematic.headlightsOff();
        break;
      case 'playTape':
        playTape(String(arg));
        break;
      case 'listenerAppear': {
        if (!body || !brain) break;
        const east = arg === 'east';
        const pt = east ? ents.points?.corridorEast : ents.points?.corridorWest;
        scripted = true;
        brain.reset();
        body.setActive(true, { x: (pt?.[0] ?? 0) + (east ? -0.3 : 0.3), z: pt?.[2] ?? 0 }, east ? Math.PI / 2 : -Math.PI / 2);
        break;
      }
      case 'tubesDie':
        // the lights go out from its end of the corridor toward you, and the stairwell lock drops back in
        flags.lightsOut = true;
        floors.ch1?.room.killTubes(ents.points?.corridorWest?.[0] ?? -10, 2.4);
        syncWorld(false);
        break;
      case 'listenerHunt':
        // the finale: it heard the lights come on, and this time it does not stop
        if (!body || !brain) break;
        flags.sighted = true;
        scripted = false;
        brain.wake();
        brain.mercy = false;
        brain.lastHeard = { x: player.position.x, z: player.position.z };
        brain.sinceHeard = 0; // it has just heard her: a fresh chase, not a stale one
        brain.awareness = 1.05;
        break;
      case 'listenerEnter': {
        // first contact: it comes up the stairs at the east end and walks the corridor to the way out
        if (!body || !brain) break;
        const east = ents.points?.corridorEast;
        scripted = false;
        brain.reset();
        body.setActive(true, { x: (east?.[0] ?? 10.3) - 0.4, z: east?.[2] ?? 0 }, Math.PI / 2);
        brain.wake();
        brain.mercy = true; // the lesson: it searches, but it will not open a locker this first time
        brain.leave(listenerSpawn);
        break;
      }
      case 'listenerHold': {
        if (!brain) break;
        const spot = spots.find((sp) => sp.hidden);
        scripted = true;
        brain.reset();
        if (spot) brain.attention = { x: spot.position.x, z: spot.position.z };
        break;
      }
      case 'badge':
        if (flags.sawBadge !== true) {
          flags.sawBadge = true;
          overlays.speak('', t('story.badge'), 5);
        }
        break;
      case 'listenerLeave':
        scripted = false;
        brain?.leave(listenerSpawn);
        break;
      default:
        for (const sc of scripts()) sc.storyEvent?.(name, arg);
    }
  };

  const cinematic = new Cinematic(scene, camera, audio);
  const sequencer = new Sequencer(sequencesJson as unknown as Record<string, SequenceDef>, {
    setInput: (m) => {
      seqInput = m;
    },
    setLetterbox: (on) => overlays.setLetterbox(on),
    lookAt: (target, dur) => {
      lookAnim = { target, t: 0, dur: Math.max(0.05, dur), fromYaw: player.yaw, fromPitch: player.pitch };
    },
    subtitle: (speaker, text, dur) => overlays.speak(speaker, text, dur),
    voice: (id, at) => {
      const pt = at ? resolvePoint(at, pointV) : null;
      audio.playVoice(id, pt ? { x: pt.x, y: pt.y, z: pt.z } : undefined);
    },
    sound: (id, at, gain) => {
      const pt = at ? resolvePoint(at, pointV) : null;
      if (pt) audio.playDistant(id as EffectName, pt.x, pt.y, pt.z, gain ?? 1, 2600);
      else audio.playFlat(id as EffectName, gain ?? 1);
    },
    fade: (to, dur) => {
      fadeTarget = to;
      fadeRate = dur > 0 ? 4 / dur : 1000;
    },
    timescale: (to, dur) => {
      timeTarget = to;
      timeRate = dur > 0 ? 3 / dur : 1000;
    },
    shake: (amount, dur) => player.shake(amount, dur),
    event: storyEvent,
  });
  // --- the floors' own scripts (B1 down), each with its own view of the game ---
  /** a floor script's flags, kept in the save under the floor's name ('ch3.drained') */
  const floorFlags = (id: FloorId): Record<string, boolean | number | string> =>
    new Proxy(flags, {
      get: (o, k) => (typeof k === 'string' ? o[`${id}.${k}`] : undefined),
      set: (o, k, v: boolean | number | string) => {
        if (typeof k === 'string') o[`${id}.${k}`] = v;
        return true;
      },
      has: (o, k) => typeof k === 'string' && `${id}.${k}` in o,
      deleteProperty: (o, k) => {
        if (typeof k === 'string') delete o[`${id}.${k}`];
        return true;
      },
    });
  const makeCtx = (f: Floor): ChapterCtx => ({
    flags: floorFlags(f.id),
    ents: f.ents,
    scene,
    camera,
    player,
    inventory,
    hud,
    overlays,
    audio,
    noise,
    sequencer,
    doors,
    pickups,
    spots,
    baked: f.room,
    story: story as unknown as StoryData,
    origin: new THREE.Vector3(...LAYOUT[f.id]),
    brain: () => brain,
    body: () => body,
    hidden: () => spots.some((sp) => sp.hidden),
    busy: () => ended || dying > 0 || !!sequencer.playing || traveling,
    addFixture: (o) => {
      const fx = new Fixture(scene, o);
      fixtures.push(fx);
      interaction.add(fx);
      return fx;
    },
    material: (name) => f.room.dynamicMaterial(name),
    inventoryChanged: () => {
      hud.setInventory(inventory.slots);
      syncWorld(false);
    },
    saveNow: () => saveNow(),
    syncWorld: () => syncWorld(),
    endChapter: (card) => endChapter(card),
    travelOn: () => {
      const ex = EXIT_OF[f.id];
      if (ex) void travel(ex[0], ex[1]);
    },
    pointLight: (color, intensity, distance) => {
      // a stand-in, never in the scene: copied into the one shared script light while on this floor
      const l = new THREE.PointLight(color, intensity, distance, 2);
      if (f.glow) console.warn(`Floor ${f.id} asked for a second script light; only the first is shown`);
      else f.glow = l;
      return l;
    },
    playTape,
    say: (clip, speaker, text, seconds, at) => {
      if (clip && voiceManifest[clip]) audio.playVoice(clip, at ? { x: at.x, y: at.y, z: at.z } : undefined, at ? 1.2 : 1);
      overlays.speak(speaker, text, seconds);
    },
    hunt: huntTo,
    setScripted: (on) => (scripted = on),
    setWading: (on) => {
      surface = on ? 'water' : levelSurface;
      noise.surfaceMultiplier = on ? TUNING.noise.waterMultiplier : 1;
    },
    setFade: (to, seconds) => {
      fadeTarget = to;
      fadeRate = seconds > 0 ? 4 / seconds : 1000;
    },
    closeUp,
    paper: (name) => paperTextures.get(name) ?? null,
    makeKeypad,
    t: (key) => t(key),
  });
  /** Give a floor its script (B1 and below; the ground floor's story is in this file). */
  const attachScript = (f: Floor): void => {
    if (f.script || f.id === 'ch1') return;
    const before = new Set(scene.children);
    f.script = makeChapterScript(f.id, makeCtx(f), { ch3: (c) => new Chapter3(c), ch4: (c) => new Chapter4(c) });
    adopt(f, before);
  };

  /** The floor's real-time lamps go to the pooled lights; with fewer lights than lamps, the nearest ones get them. */
  const placeDynLights = (): void => {
    const f = floors[currentFloor];
    if (!f) return;
    const [ox, oy, oz] = LAYOUT[currentFloor];
    const pp = player.position;
    const lamps = (f.def.dynLights ?? [])
      .map((l) => ({ l, d: Math.hypot((l.p[0] ?? 0) + ox - pp.x, (l.p[2] ?? 0) + oz - pp.z) }))
      .sort((a, b) => a.d - b.d)
      .map((e) => e.l);
    dynPool.forEach((light, i) => {
      const l = lamps[i];
      light.intensity = l ? l.intensity : 0;
      if (!l) return;
      light.color.set(l.color);
      light.distance = l.distance;
      light.position.set((l.p[0] ?? 0) + ox, (l.p[1] ?? 0) + oy, (l.p[2] ?? 0) + oz);
    });
  };

  /** You are on floor `id` now: show it, light it, give it its air and sound, and give the Listener its map. */
  const applyFloor = (id: FloorId): void => {
    const f = floors[id];
    if (!f) return;
    currentFloor = id;
    flags.floor = id;
    for (const k of FLOORS) {
      const g = floors[k];
      if (g) g.group.visible = k === id;
    }
    if (!f.probeBaked) {
      f.probeBaked = true;
      f.room.bakeReflectionProbe(gl, f.probe, TUNING.post.probeIntensity);
    }
    f.room.useEnvironment(TUNING.post.probeIntensity);
    f.room.reduceFlashing = settings.data.reduceFlashing;
    baked = f.room;
    atmosphere = f.atmosphere;
    exterior = f.exterior;
    baseExposure = f.def.fx.exposure;
    fog.color.set(f.def.fx.fog.color);
    fog.density = f.def.fx.fog.density;
    background.set(f.def.fx.fog.color);
    scene.fog = fog;
    scene.background = background;
    audio.setReverbZone(f.def.reverb as ReverbZone);
    levelSurface = f.def.surface as Surface;
    surface = levelSurface;
    noise.surfaceMultiplier = 1;
    placeDynLights();
    dread?.setEnts(f.ents);
    grid = f.grid;
    const L = f.ents.listener;
    listenerSpawn = L ? { x: L.spawn[0] ?? 0, z: L.spawn[1] ?? 0 } : { x: player.position.x, z: player.position.z };
    brainWorld.patrol = (L?.patrol ?? []).map((w) => ({ x: w[0] ?? 0, z: w[1] ?? 0 }));
    brainWorld.hidingSpots = (f.ents.hidingSpots ?? []).map((h) => ({ id: h.id, x: h.exit[0] ?? 0, z: h.exit[2] ?? 0 }));
    if (body && f.grid) {
      body.grid = f.grid;
      body.floorY = LAYOUT[id][1];
    }
  };
  const wait = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));
  /** Stand at `at` on floor `id` (in the dark until the floor has loaded, if it has not yet). */
  const goFloor = (id: FloorId, at: Spawn): Promise<void> => {
    if (floors[id]) {
      player.teleport(at);
      applyFloor(id);
      return Promise.resolve();
    }
    fade = 1;
    fadeTarget = 1;
    player.controlLocked = true;
    return ensureFloor(id).then(
      (f) => {
        player.teleport(at);
        applyFloor(id);
        preloadAround(id);
        return Promise.race([gl.compileAsync(f.group, camera, scene).catch(() => undefined), wait(3000)]).then(() => {
          player.controlLocked = false;
          fadeTarget = 0;
        });
      },
      () => {
        player.controlLocked = false;
        fadeTarget = 0;
        hud.toast(t('hud.floorFailed'));
      },
    );
  };

  let traveling = false;
  /** it was close behind when you went through: it comes through the same way a few seconds later */
  let follow: { floor: FloorId; x: number; z: number; yaw: number; t: number; warned: boolean } | null = null;
  /** the furthest floor reached: the objective follows its story */
  const deepest = (): FloorId => [...FLOORS].reverse().find((id) => id === 'ch1' || flags[`visited:${id}`] === true) ?? 'ch1';
  /** Through the stairwell door, into the lift or through the bulkhead: a short way in the dark to another floor. */
  const travel = async (key: string, kind: 'stairs' | 'lift' | 'bulkhead'): Promise<void> => {
    const a = ARRIVAL[key];
    if (!a || traveling || ended || dying > 0) return;
    traveling = true;
    const st = brain?.state;
    const chased = !!body?.active && (st === 'CHASE' || st === 'SEARCH' || st === 'INVESTIGATE');
    const pp = player.position;
    closeUp.cancel();
    for (const sp of spots) sp.forceOut();
    player.controlLocked = true;
    input.releaseAll();
    fadeTarget = 1;
    fadeRate = kind === 'lift' ? 2.5 : 6;
    if (kind === 'lift') {
      audio.playEffect('switch', pp.x, pp.y + 1.2, pp.z, 1);
      audio.playEffect('scrape', pp.x, pp.y + 2.2, pp.z, 0.7);
    } else audio.playEffect(kind === 'stairs' ? 'doorOpen' : 'scrape', pp.x, pp.y + 1.2, pp.z, 0.9);
    noise.emit('doorNormal', pp.x, pp.y, pp.z);
    let f: Floor;
    try {
      [f] = await Promise.all([ensureFloor(a.floor), wait(kind === 'lift' ? 1800 : 700)]);
    } catch {
      hud.toast(t('hud.floorFailed'));
      fadeTarget = 0;
      player.controlLocked = false;
      traveling = false;
      return;
    }
    if (ended) {
      traveling = false;
      return;
    }
    const first = flags[`visited:${a.floor}`] !== true;
    brain?.reset();
    body?.setActive(false);
    pendingNoise.length = 0;
    follow = null;
    const at = worldSpawn(a.floor, a.spawn);
    player.teleport(at);
    applyFloor(a.floor);
    // the floor's materials compile and its textures upload while it is still dark
    // (never wait in the dark for long: what is not ready by then compiles on first sight)
    await Promise.race([gl.compileAsync(f.group, camera, scene).catch(() => undefined), wait(3000)]);
    if (chased && !first) {
      const yaw = (a.spawn.yawDeg * Math.PI) / 180;
      // just behind where you came in, facing the way you face
      follow = { floor: a.floor, x: at.x + Math.sin(yaw) * 0.5, z: at.z + Math.cos(yaw) * 0.5, yaw, t: 4, warned: false };
      director.awayTimer = Math.max(director.awayTimer, 20); // (it is the one coming through the door, not a fresh visit)
    } else director.awayTimer = Math.max(director.awayTimer, first ? 50 : 18);
    if (first) {
      flags[`visited:${a.floor}`] = true;
      const above = FLOORS[FLOORS.indexOf(a.floor) - 1];
      if (above) completedChapters.add(above);
    }
    checkpoint = `arrive:${key}`;
    saveNow();
    preloadAround(a.floor);
    audio.playEffect(kind === 'lift' ? 'switch' : 'doorSlow', at.x, at.y + 1.2, at.z, 0.8);
    fadeTarget = 0;
    fadeRate = 2.5;
    player.controlLocked = false;
    traveling = false;
    if (first) {
      const intro = a.floor !== 'ch1' && flags[`${a.floor}.introDone`] !== true;
      if (intro) f.script?.intro();
      window.setTimeout(
        () => {
          if (currentFloor === a.floor && !ended) overlays.caption([t(`floor.${a.floor}` as StringKey), `^${t(`floor.${a.floor}sub` as StringKey)}`], 4.5);
        },
        intro ? 5200 : 600,
      );
    }
  };
  attachScript(bootF);

  /** Stop any cinematic and clear its effects (death, reload, quitting). */
  const resetCinematics = (): void => {
    closeUp.cancel();
    sequencer.cancel();
    scripted = false;
    lookAnim = null;
    overlays.stopTape();
    timeTarget = 1;
  };

  // --- save / load ---
  /** chapters finished in any playthrough; kept across new games */
  const completedChapters = new Set<string>();
  const makeSave = (): SaveData => ({
    ...freshSave(chapter, checkpoint),
    inventory: inventory.toJSON(),
    // what was taken, and doors left open, on floors that have not loaded yet carry over as they were
    pickedUp: [...new Set([...carried.pickedUp.filter((id) => !pickups.some((p) => p.id === id)), ...pickups.filter((p) => p.taken).map((p) => p.id)])],
    doors: { ...carried.doors, ...Object.fromEntries(doors.map((d) => [d.id, d.isOpen])) },
    collected: { tapes: [...collected.tapes], notes: [...collected.notes] },
    flags: { ...flags },
    seenSequences: [...sequencer.seen],
    chaptersCompleted: [...completedChapters],
    flashlightCharge: charge.charge,
    playSeconds,
  });
  let lastSave: SaveData = makeSave();
  const applySave = (data: SaveData): Promise<void> => {
    for (const s of spots) s.forceOut();
    checkpoint = data.checkpoint;
    carried = { pickedUp: [...data.pickedUp], doors: { ...data.doors } };
    inventory.restore(data.inventory);
    for (const p of pickups) p.setTaken(data.pickedUp.includes(p.id));
    for (const d of doors) d.setOpen(data.doors[d.id] ?? false);
    collected.tapes = [...data.collected.tapes];
    collected.notes = [...data.collected.notes];
    charge.charge = data.flashlightCharge >= 0 ? data.flashlightCharge : TUNING.flashlight.chargeSeconds;
    for (const k of Object.keys(flags)) delete flags[k];
    Object.assign(flags, FLAG_DEFAULTS, data.flags);
    flags.done = false; // the end can be replayed from the last checkpoint
    for (const id of data.seenSequences) sequencer.seen.add(id);
    for (const id of data.chaptersCompleted) completedChapters.add(id);
    syncWorld();
    director.awayTimer = flags.power === true ? 12 : TUNING.director.firstAppearance;
    playSeconds = data.playSeconds;
    hud.setInventory(inventory.slots);
    lastSave = data;
    follow = null;
    // where to stand: the checkpoint, or the foot of the stairs, lift or bulkhead last come through
    const arrive = data.checkpoint.startsWith('arrive:') ? ARRIVAL[data.checkpoint.slice(7)] : undefined;
    const cp = checkpoints.find((c) => c.id === data.checkpoint);
    const fl = checkpointFloor(data.checkpoint) ?? (isFloor(data.flags.floor) ? data.flags.floor : 'ch1');
    return goFloor(fl, arrive ? worldSpawn(arrive.floor, arrive.spawn) : (cp?.spawn ?? spawn));
  };
  const saveNow = (): void => {
    lastSave = makeSave();
    saves.save(lastSave);
  };
  /** what a floor's story leaves behind once it is done (to start further down the building) */
  const DONE: Record<FloorId, Record<string, boolean | number | string>> = {
    ch1: {
      introDone: true,
      openingDone: true,
      power: true,
      chiefOpen: true,
      walkpast: 'done',
      passed: true,
      sighted: true,
      heardToby: true,
      firstHunt: true,
      firstChaseDone: true,
      ownVoice: true,
      cameForTape: true,
      sawBadge: true,
      ...Object.fromEntries((FB?.needs ?? []).map((n) => [`fuse:${n}`, true])),
    },
    ch2: { 'ch2.introDone': true, 'ch2.liftUsed': true, 'ch2.vaultSeen': true, 'ch2.nextAisle': true, 'ch2.readLog': true, 'ch2.code': true, 'open:door_lift': true },
    ch3: { 'ch3.introDone': true, 'ch3.heardT13': true, 'ch3.drained': true, 'ch3.brother': 'done', 'ch3.chase': true, 'ch3.sawWater': true, 'ch3.lockerOpen': true, 'ch3.triedDoor': true },
    ch4: {},
  };
  const ARRIVE_BY: Record<FloorId, string> = { ch1: 'stairsUp', ch2: 'stairsDown', ch3: 'liftDown', ch4: 'hallIn' };
  /** A fresh game that starts at a floor's door, with the floors above it done. */
  const startAt = (id: FloorId): Promise<void> => {
    const preset: Record<string, boolean | number | string> = { ...FLAG_DEFAULTS };
    for (const k of FLOORS.slice(0, FLOORS.indexOf(id))) Object.assign(preset, DONE[k]);
    for (const k of FLOORS.slice(0, FLOORS.indexOf(id) + 1)) preset[`visited:${k}`] = true;
    const done = applySave({ ...freshSave(chapter, `arrive:${ARRIVE_BY[id]}`), flags: preset, seenSequences: [...sequencer.seen], chaptersCompleted: [...completedChapters] });
    saveNow();
    return done;
  };
  const loaded = params.has('new') ? { status: 'none' as const } : saves.load();
  // what carries across games: chapters finished, films seen
  if (bootSave?.status === 'ok') {
    for (const id of bootSave.data.chaptersCompleted) completedChapters.add(id);
    for (const id of bootSave.data.seenSequences) sequencer.seen.add(id);
  }
  applyFloor(bootFloor);
  if (startAtFloor) void startAt(startAtFloor);
  else if (savedHere) void applySave(savedHere);
  else saveNow();
  booted = true;
  const playIntroScene = (): void => {
    sequencer.play('ch1_intro', () => {
      flags.introDone = true;
      saveNow();
    });
  };
  const startIntro = (): void => {
    if (params.has('nointro')) return;
    if (currentFloor !== 'ch1') {
      // started further down the building: that floor's own opening
      if (flags[`${currentFloor}.introDone`] !== true) floors[currentFloor]?.script?.intro();
      return;
    }
    if (flags.introDone === true) return;
    if ((flags.openingDone !== true || params.has('cine')) && !params.has('nocine')) void startOpening();
    else playIntroScene();
  };

  // --- the opening film (src/story/Cinematic.ts, sequence `opening`)
  let openingDoorWasOpen = false;
  const startOpening = async (): Promise<void> => {
    mode = 'cinema';
    hud.setVisible(false);
    touch.setVisible(false);
    overlays.setObjective('');
    fade = 1;
    fadeTarget = 1;
    flashlightWanted = false;
    audio.setMusic({ unease: 0.18, pulse: 0, perc: 0, riser: 0 });
    const door = doors.find((d) => d.id === 'door_switchboard');
    cineDoor = door ? door.centre.clone() : null;
    const radioDef = (floors.ch1?.def.models ?? []).find((m) => m.id === 'vintage_radio_transceiver');
    const r = radioDef?.p ?? [-3.06, 0.785, 4.56];
    const figure = body ? body.makeFigure() : null;
    (figure?.userData.pose as ((k: 'back' | 'watch') => void) | undefined)?.('watch');
    if (cineDoor) {
      // just outside the door, looking in
      cineDoor.z -= 0.35;
    }
    try {
      await cinematic.prepare({ radio: new THREE.Vector3(r[0], r[1], r[2]), doorway: cineDoor ?? new THREE.Vector3(-4, 0, 0.6), figure });
    } catch (err) {
      // a film that cannot be built must never leave the player on a black screen
      console.error('Opening film failed to load; starting play', err);
      if (mode === 'cinema') finishOpening();
      return;
    }
    if (mode !== 'cinema') return; // left for the title while loading
    if (door) {
      openingDoorWasOpen = door.isOpen;
      door.setOpen(true);
    }
    cinematic.start();
    sequencer.play('opening', finishOpening);
  };
  const finishOpening = (): void => {
    cinematic.end();
    overlays.setSkipHint(false);
    const door = doors.find((d) => d.id === 'door_switchboard');
    if (door) door.setOpen(openingDoorWasOpen);
    flags.openingDone = true;
    camera.fov = TUNING.camera.fov.base;
    camera.updateProjectionMatrix();
    mode = 'playing';
    hud.setVisible(true);
    touch.setVisible(useTouch);
    fade = 1;
    fadeTarget = 1;
    saveNow();
    playIntroScene();
  };

  /** Death, or the dev reload key: black out, restore the last checkpoint, fade back in. */
  const reloadCheckpoint = (): void => {
    fadeTarget = 1;
    fadeRate = 10;
    window.setTimeout(() => {
      resetCinematics();
      void applySave(lastSave);
      brain?.reset();
      body?.setActive(false);
      director.reset();
      flashlightWanted = false;
      fadeTarget = 0;
    }, 350);
  };

  // --- audio + noise wiring ---
  audio.whenReady(() => audio.startAmbience(windAt));
  audio.whenReady(() => creatureVoice.start());
  bus.on('player:step', (e) => {
    audio.footstep(surface, e.x, e.y, e.z, TUNING.audio.stepGain[e.gait]);
    noise.emit(STEP_NOISE[e.gait], e.x, e.y, e.z);
  });

  // --- UI ---
  const useTouch = params.has('touch') || (navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches);
  input.pointerLockEnabled = !useTouch;
  const touch = new TouchControls(ui, input, settings);
  closeUp.onChange = (on) => {
    input.pointerLockEnabled = !on && !useTouch;
    input.releaseAll();
    touch.setVisible(!on && useTouch && mode === 'playing');
    document.body.classList.toggle('closeup', on);
  };
  touch.setVisible(useTouch);
  const breathButton = touch.addButton({ action: 'holdBreath', label: 'btn.holdBreath', right: 200, bottom: 100, size: 60, mode: 'hold' });
  breathButton.hidden = true;
  const perf = new PerfHud(ui, gl);
  touch.addButton({ action: 'pause', label: 'btn.pause', right: 16, bottom: 0, top: 12, size: 56, mode: 'tap' });
  if (debug) {
    perf.toggle();
    touch.addButton({ action: 'debug', label: 'btn.debug', right: 84, bottom: 0, top: 12, size: 56, mode: 'tap' });
  }

  // --- state ---
  let paused = false;
  let benchmarking = false;
  let flashlightWanted = false;
  let lightHeld = 0;
  let lightWasHeld = false;
  let windClick = 0;
  let windNoise = 0;
  let recorderRaised = 0;
  let threatOn = params.has('threat');
  let cpTimer = 0;
  let gaspTimer = 0;
  bus.on('quality:benchmark', ({ running }) => (benchmarking = running));
  bus.on('quality:changed', () => {
    flashlight.applyQuality(quality.preset);
    post.applyQuality(quality.preset);
  });
  const forced = params.get('quality');
  quality.init(forced === 'low' || forced === 'medium' || forced === 'high' ? (forced as QualityName) : undefined);

  const refreshMessage = (): void => {
    const text = mode !== 'playing' || paused
      ? ''
      : benchmarking
        ? t('hud.calibrating')
        : !useTouch && !input.pointerLocked && !closeUp.active
          ? t('hud.clickToLook')
          : '';
    if (msg.textContent !== text) msg.textContent = text;
    msg.hidden = text === '';
  };

  const AD = TUNING.post.dof;
  const FL = TUNING.flashlight;
  const forward = new THREE.Vector3();
  const up = new THREE.Vector3();
  const toThreat = new THREE.Vector3();
  const liveThreat = new THREE.Vector3();
  const threat = ents.debugThreat ? new THREE.Vector3(ents.debugThreat[0], ents.debugThreat[1], ents.debugThreat[2]) : null;

  /** One simulation step of the Listener: hear, decide, move, and act on what it decided. */
  const stepListener = (dt: number): void => {
    if (!brain || !body) return;
    const hiddenSpot = spots.find((s) => s.hidden) ?? null;
    const heard = pendingNoise.splice(0);
    const arrived = body.update(dt, brain);
    const out = brain.update({
      dt,
      selfX: body.position.x,
      selfZ: body.position.z,
      heard: body.active ? heard : [],
      playerX: player.position.x,
      playerZ: player.position.z,
      playerHiddenIn: hiddenSpot?.id ?? null,
      playerNoisyRecently: noise.heardWithin(TUNING.listener.searchRecentNoiseSeconds, 0.5),
      arrived,
    });
    creatureVoice.update(dt, body, brain, out.chaseStarted);

    // doors: it stops, works the handle for a moment, then opens it (which makes its own noise)
    if (body.active && brain.speed > 0) {
      const door = doors.find((d) => !d.isOpen && !d.locked && Math.abs(d.centre.y - body!.position.y) < 3 && Math.hypot(d.centre.x - body!.position.x, d.centre.z - body!.position.z) < TUNING.listener.doorReach);
      if (door) {
        body.hold = 0.1;
        doorWait += dt;
        if (doorWait >= TUNING.listener.doorOpenDelay) {
          doorWait = 0;
          const before = pendingNoise.length;
          door.move(1, 'normal');
          pendingNoise.length = before; // it does not react to the noise it makes itself
        }
      } else doorWait = 0;
    }

    if (out.chaseStarted) {
      audio.playFlat('sting', 0.6); // under its scream (CreatureVoice)
      if (dread) dread.shock = 1;
    }
    if (out.lure) {
      // it calls out in a voice it has taken; the first time, it is her brother's
      const near = Math.hypot(body.position.x - player.position.x, body.position.z - player.position.z) < 14;
      const toby = flags.heardToby !== true && near && !!voiceManifest.lure_mara;
      const pick = toby ? 'lure_mara' : voicesJson.lures[Math.floor(Math.random() * voicesJson.lures.length)]!;
      body.headPosition(pointV);
      audio.playVoice(pick, { x: pointV.x, y: pointV.y, z: pointV.z }, 1.2);
      const line = voiceManifest[pick]?.lines[0];
      if (toby) {
        flags.heardToby = true;
        overlays.speak('TOBY?', line?.text ?? 'Mara?', 2.4);
        window.setTimeout(() => {
          if (!ended && dying === 0) overlays.speak('', "(It isn't him. He said it would use his voice.)", 4);
        }, 2700);
      } else if (line && near) overlays.speak('THE VOICE', line.text, 2.6);
    }
    if (out.openSpot) {
      const s = spots.find((sp) => sp.id === out.openSpot);
      if (s) audio.playEffect('lockerIn', s.position.x, s.position.y, s.position.z, 1.2);
    }
    if (out.left) {
      body.setActive(false);
      // (story visits always really leave)
      const storyVisit = flags.walkpast === 'active' || flags.firstChase === true || brain.mercy || scripted;
      const heardLast = brain.lastHeard;
      if (currentFloor !== 'ch1') brain.mercy = false; // a scripted visit's mercy lasts that one visit
      if (flags.walkpast === 'active') {
        // first contact is over: from now on it comes back while you search
        flags.walkpast = 'done';
        brain.mercy = false;
        director.awayTimer = 40 + Math.random() * 15;
        saveNow();
      }
      if (flags.firstChase === true) {
        // the first hunt is over: the lights stutter back and the stairwell lock lets go
        flags.firstChase = false;
        flags.firstChaseDone = true;
        flags.lightsOut = false;
        syncWorld();
        audio.playFlat('switch', 1);
        hud.toast(t('hud.lightsBack'), 4.5);
        director.awayTimer = 20;
        saveNow();
      }
      // sometimes it only pretends to go: a few seconds later it is back in, at the last place it heard you
      const DB = TUNING.listener.doubleBack;
      if (!storyVisit && heardLast && playSeconds - lastChaseAt > DB.quietSeconds && Math.random() < DB.chance) {
        director.awayTimer = DB.delay[0]! + Math.random() * (DB.delay[1]! - DB.delay[0]!);
        pendingHunt = { x: heardLast.x, z: heardLast.z, awareness: 0.65 };
      }
    }
    // first contact found nothing: it carries on out of the building
    if ((flags.firstChase === true || flags.walkpast === 'active') && !scripted && brain.state === 'PATROL' && !brain.leaving) brain.leave(listenerSpawn);
    if (out.attack && dying === 0) {
      dying = 0.0001;
      deathCut = false;
      buzz([60, 40, 160]);
      resetCinematics();
      for (const s of spots) s.forceOut();
      player.controlLocked = true;
      interaction.active = false;
      audio.playFlat('sting', 1.2);
      // it screams into your face as the view is dragged round onto it and narrows
      body.headPosition(pointV);
      audio.playSample('shriek', pointV, 1.8, { refDistance: 3 });
      player.zoomFov = 40;
    }
    if (brain.state === 'CHASE') lastChaseAt = playSeconds;

    if (scripted) return;
    if (flags.walkpast !== 'done' && flags.sighted !== true) return;
    const camping = !!hiddenSpot && body.active && Math.hypot(hiddenSpot.position.x - body.position.x, hiddenSpot.position.z - body.position.z) < TUNING.director.campRadius;
    const cmd = director.update({ dt, state: brain.state, leaving: brain.leaving, patrolLoops: brain.patrolLoops, chaseEnded: out.chaseEnded, campingHiddenPlayer: camping });
    if (cmd === 'wake') {
      if (spawnListener()) {
        if (flags.heardToby !== true) brain.lureSoon();
        // it heard the tape of her voice in the Chief's office, and comes to see
        if (currentFloor === 'ch1' && flags.ownVoice === true && flags.cameForTape !== true) {
          flags.cameForTape = true;
          const at = ents.points?.chiefDoorway;
          if (at) brain.lastHeard = { x: at[0] ?? 0, z: (at[2] ?? 0) + 0.4 };
          brain.awareness = 0.7;
        }
        const lockDoor = doors.find((d) => d.id === FB?.unlocks);
        if (currentFloor === 'ch1' && lockDoor && flags.power === true && flags.firstHunt !== true) {
          flags.firstHunt = true;
          brain.lastHeard = { x: lockDoor.centre.x - 1, z: lockDoor.centre.z };
          brain.awareness = 0.7; // it heard the maglock drop
        }
      }
    } else if (cmd === 'leave') brain.leave(listenerSpawn);
  };

  const headAt = new THREE.Vector3();
  /** Caught: the view is dragged round to its face, then black, then the last checkpoint. No gore. */
  const deathFrame = (frameDt: number): void => {
    dying += frameDt;
    if (body) {
      body.headPosition(headAt).sub(camera.position);
      const wantYaw = Math.atan2(-headAt.x, -headAt.z);
      const wantPitch = Math.atan2(headAt.y, Math.hypot(headAt.x, headAt.z));
      let d = wantYaw - player.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      player.yaw += d * Math.min(1, frameDt * 12);
      player.pitch = damp(player.pitch, wantPitch, 12, frameDt);
    }
    const shake = settings.data.reduceShake ? 0.2 : 1;
    player.pitch += (Math.random() - 0.5) * 0.03 * shake;
    player.yaw += (Math.random() - 0.5) * 0.03 * shake;
    // ...and then nothing: a hard cut to black, and the ringing in your ears
    if (dying > TUNING.death.grabSeconds && !deathCut) {
      deathCut = true;
      fade = 1;
      fadeTarget = 1;
      audio.playFlat('tinnitus', 0.7);
    }
    if (dying > TUNING.death.grabSeconds + TUNING.death.blackSeconds) {
      dying = 0;
      player.zoomFov = null;
      resetCinematics();
      brain?.reset();
      body?.setActive(false);
      director.reset();
      pendingNoise.length = 0;
      void applySave(lastSave);
      flashlightWanted = false;
      player.controlLocked = false;
      interaction.active = true;
      fadeTarget = 0;
    }
  };

  let wasModal = false;
  let hintTimer = 0;
  let hintKey = '';
  let passWait = 0;
  let readingNote: { title: string; body: string } | null = null;
  let readingWall: { at: number[]; title: string; body: string } | null = null;
  let useWasHeld = false;
  let beatClock = 0;
  let skipHeld = 0;
  const lookSink = { x: 0, y: 0 };
  const gameFrame = (frameDt: number, alpha: number): void => {
    playSeconds += frameDt;
    overlays.update(frameDt);
    const modal = overlays.modalOpen;
    if (modal !== wasModal) {
      wasModal = modal;
      if (modal) {
        player.controlLocked = true;
        input.releaseAll();
        if (document.pointerLockElement) document.exitPointerLock();
      } else if (dying === 0 && !ended && spots.every((sp) => sp.state === 'out')) player.controlLocked = false;
    }
    if (FB && !ended && deepest() === 'ch1') {
      const n = fuseCount();
      const o = story.objectives;
      overlays.setObjective(flags.power === true ? o.reachStairs : n >= FB.needs.length ? o.placeFuses : `${o.findFuses} (${n}/${FB.needs.length})`);
      // a nudge after three minutes without progress
      const key = `${n}|${String(flags.chiefOpen)}|${String(flags.power)}`;
      if (key !== hintKey) {
        hintKey = key;
        hintTimer = 0;
      }
      hintTimer += frameDt;
      if (hintTimer >= TUNING.hint.idleSeconds) {
        hintTimer = 0;
        const h = story.hints;
        hud.toast(flags.power === true ? h.stairs : n >= FB.needs.length ? h.fusebox : n === FB.needs.length - 1 && flags.chiefOpen !== true ? h.code : h.fuses, 7);
      }
    }
    // the objective follows the story of the furthest floor reached
    const lead = deepest() === 'ch1' ? null : (floors[deepest()]?.script ?? null);
    if (lead && !ended) {
      overlays.setObjective(lead.objective());
      const key = lead.progressKey();
      if (key !== hintKey) {
        hintKey = key;
        hintTimer = 0;
      }
      hintTimer += frameDt;
      if (hintTimer >= TUNING.hint.idleSeconds) {
        hintTimer = 0;
        const h = lead.hint();
        if (h) hud.toast(h, 7);
      }
    }
    for (const [id, r] of radios) {
      r.left -= frameDt;
      r.tick -= frameDt;
      const [rx = 0, ry = 0, rz = 0] = r.at;
      if (r.tick <= 0) {
        r.tick = 1.5;
        noise.emit('radio', rx, ry, rz);
        audio.playEffect('static', rx, ry, rz, 0.9);
      }
      if (r.left <= 0) {
        radios.delete(id);
        flags[`dead:${id}`] = true;
        if (Math.hypot(rx - player.position.x, rz - player.position.z) < 8) hud.toast(t('hud.radioDead'), 3.5);
      }
    }
    const hidden = spots.some((s) => s.hidden);
    const hideAmount = spots.reduce((a, s) => Math.max(a, s.amount), 0);

    // ---- flashlight: tap toggles, hold winds (3 s, loud)
    const lightHeldNow = input.isHeld('flashlight');
    input.consumePressed('flashlight');
    if (lightHeldNow) lightHeld += frameDt;
    const winding = lightHeldNow && lightHeld >= TUNING.interact.holdThreshold;
    if (!lightHeldNow && lightWasHeld) {
      if (lightHeld < TUNING.interact.holdThreshold) {
        flashlightWanted = !flashlightWanted;
        audio.playEffect('switch', camera.position.x, camera.position.y - 0.3, camera.position.z, 0.5);
      }
      lightHeld = 0;
    }
    lightWasHeld = lightHeldNow;
    if (charge.update(frameDt, flashlightWanted, winding)) flashlightWanted = true; // a finished wind leaves it on
    if (charge.winding) {
      windClick -= frameDt;
      windNoise -= frameDt;
      if (windClick <= 0) {
        windClick = 0.11;
        audio.playEffect('ratchet', camera.position.x, camera.position.y - 0.35, camera.position.z, 0.7);
      }
      if (windNoise <= 0) {
        windNoise = 0.35;
        noise.emit('wind', player.position.x, player.position.y, player.position.z);
      }
    }
    flashlight.on = flashlightWanted && charge.charge > 0;
    flashlight.winding = charge.winding;
    flashlight.setHeld(hideAmount < 0.5 && !inspector.open);
    // its signal: close to it, the torch stutters the way the mains lights do (gently, with reduced flashing)
    nearClock += frameDt;
    const nearD = body?.active ? Math.hypot(body.position.x - player.position.x, body.position.z - player.position.z) : 99;
    const nearK = Math.max(0, 1 - nearD / TUNING.listener.nearFlickerDistance);
    const stutter =
      nearK <= 0
        ? 1
        : settings.data.reduceFlashing
          ? 1 - nearK * 0.3 * (0.5 + 0.5 * Math.sin(nearClock * 3))
          : Math.sin(nearClock * 37) * Math.sin(nearClock * 13.1) > 0.92 - nearK * 0.75
            ? 0.12
            : 1 - nearK * 0.2;
    flashlight.brightness = stutter * charge.brightness * (dread?.flashlightFactor ?? 1) * (charge.winding ? FL.windBrightness : 1) * (inspector.open ? 0.22 : readingWall ? 0.1 : closeUp.active ? 0.25 : 1);

    // ---- recorder: hold to raise the microphone; you move slowly while listening
    const recHeld = input.isHeld('recorder') && !hidden;
    recorderRaised = damp(recorderRaised, recHeld ? 1 : 0, TUNING.recorder.raiseRate, frameDt);
    player.speedMultiplier = 1 + (TUNING.recorder.speedMultiplier - 1) * recorderRaised;

    // ---- cinematics: a forced look overrides the player's own; holding Use skips a sequence seen before
    sequencer.update(frameDt);
    if (sequencer.playing && sequencer.canSkip) {
      skipHeld = input.isHeld('interact') ? skipHeld + frameDt : 0;
      if (skipHeld > 0.6) {
        skipHeld = 0;
        sequencer.skip();
        lookAnim = null;
        overlays.stopTape();
      }
    } else skipHeld = 0;
    if (lookAnim) {
      lookAnim.t += frameDt;
      const pt = resolvePoint(lookAnim.target, pointV);
      if (pt) {
        const dx = pt.x - camera.position.x;
        const dy = pt.y - camera.position.y;
        const dz = pt.z - camera.position.z;
        const k = Math.min(1, lookAnim.t / lookAnim.dur);
        const e = k * k * (3 - 2 * k);
        let d = Math.atan2(-dx, -dz) - lookAnim.fromYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        player.yaw = lookAnim.fromYaw + d * e;
        player.pitch = lookAnim.fromPitch + (Math.atan2(dy, Math.hypot(dx, dz)) - lookAnim.fromPitch) * e;
      }
      if (lookAnim.t >= lookAnim.dur && !(lookAnim.target === '__wall' && readingWall)) lookAnim = null;
    }
    // ---- holding something up to read, or leaning in to a plaque
    const useHeld = input.isHeld('interact');
    const useReleased = useWasHeld && !useHeld;
    useWasHeld = useHeld;
    if (inspector.open) {
      input.consumeLook(lookSink);
      inspector.update(frameDt, lookSink.x, lookSink.y);
      if (useReleased && inspector.mode === 'read') inspector.close();
    } else inspector.update(frameDt, 0, 0);
    if (readingNote && !inspector.open) readingNote = null;
    if (readingNote && inspector.open && inspector.mode === 'read') {
      const rn = readingNote;
      overlays.setInspect({ transcript: () => overlays.showNote(rn.title, rn.body), close: () => inspector.close() });
    } else if (readingWall) {
      const rw = readingWall;
      overlays.setInspect({ transcript: () => overlays.showNote(rw.title, rw.body), close: () => (readingWall = null) });
      if (!lookAnim) lookAnim = { target: '__wall', t: 0, dur: 0.5, fromYaw: player.yaw, fromPitch: player.pitch };
      player.zoomFov = 40;
      if (useReleased) readingWall = null;
    } else overlays.setInspect(null);
    if (!readingWall && dying === 0 && player.zoomFov !== null) player.zoomFov = null;
    player.cinematicLock = seqInput !== 'full' || inspector.open || !!readingWall || closeUp.active;
    if (lookAnim || seqInput === 'none' || readingWall || closeUp.active) input.consumeLook(lookSink);

    // ---- Chapter 1 script: first contact, the creature passing your locker, and the escape
    if (currentFloor === 'ch1' && !ended && dying === 0 && !sequencer.playing && !traveling) {
      const pp = player.position;
      if (!flags.walkpast && flags.introDone === true && flags.power !== true && !hidden && (fuseCount() >= 1 || playSeconds > 110)) {
        flags.walkpast = 'active';
        sequencer.play('ch1_walkpast');
      }
      const zone = ents.sightingZone;
      if (flags.power === true && flags.sighted !== true && zone && !hidden && pp.x >= zone.min[0]! && pp.x <= zone.max[0]! && pp.z >= zone.min[1]! && pp.z <= zone.max[1]!) {
        sequencer.play('ch1_first_sighting');
      }
      const spot = spots.find((sp) => sp.hidden);
      if ((flags.firstChase === true || flags.walkpast === 'active') && flags.passed !== true && spot && body?.active) {
        const d = Math.hypot(body.position.x - spot.position.x, body.position.z - spot.position.z);
        passWait = d < 2.8 && body.moving === 0 ? passWait + frameDt : 0;
        if (passWait > 0.7) {
          flags.passed = true;
          sequencer.play('ch1_it_passes');
        }
      }
    }

    if (!ended && dying === 0 && !traveling) floors[currentFloor]?.script?.frame(frameDt);
    // it was close behind on the stairs: it comes through the door after you
    if (follow && !traveling) {
      const fw = follow;
      fw.t -= frameDt;
      const fy = LAYOUT[fw.floor][1] + 1.2;
      if (!fw.warned && fw.t <= 1.6) {
        // you hear it at the door first
        fw.warned = true;
        audio.playEffect('scrape', fw.x, fy, fw.z, 1);
        audio.playEffect('knock', fw.x, fy, fw.z, 0.9);
      }
      // it comes through once she has moved off the door (or gives up waiting and comes anyway)
      const clear = Math.hypot(player.position.x - fw.x, player.position.z - fw.z) > 3 || fw.t < -6;
      if (fw.t <= 0 && clear) {
        follow = null;
        if (fw.floor === currentFloor && body && brain && dying === 0 && !ended) {
          brain.reset();
          body.setActive(true, { x: fw.x, z: fw.z }, fw.yaw);
          brain.wake();
          brain.mercy = false;
          brain.lastHeard = { x: player.position.x, z: player.position.z };
          brain.sinceHeard = 0;
          brain.awareness = 1;
          audio.playEffect('doorSlam', fw.x, fy, fw.z, 1.1);
        }
      }
    }

    player.chased = brain?.state === 'CHASE' || dying > 0;
    player.frameUpdate(frameDt, alpha);
    closeUp.apply(frameDt);
    for (const s of spots) s.update(frameDt);
    interaction.active = recorderRaised < 0.5 && !modal && dying === 0 && !ended && !traveling && !sequencer.playing && !inspector.open && !readingWall && !closeUp.active;
    interaction.update(frameDt);
    const target = interaction.current;
    hud.setPrompt(sequencer.playing || closeUp.active ? null : target ? t(target.prompt()) : null);
    overlays.setSkipHint(!!sequencer.playing && sequencer.canSkip);

    // ---- breath (only matters while hiding)
    breath.update(frameDt, hidden && input.isHeld('holdBreath'));
    breathButton.hidden = !hidden;
    hud.setBreath(hidden, breath.air / TUNING.player.holdBreath.max, breath.holding);
    hud.setHidden(hideAmount);
    // out of stamina: loud breathing gives you away unless you hold it
    if (player.stamina.exhausted && !breath.holding) {
      gaspTimer -= frameDt;
      if (gaspTimer <= 0) {
        gaspTimer = 1.1;
        noise.emit('exhausted', player.position.x, player.position.y, player.position.z);
        audio.playEffect('exhale', camera.position.x, camera.position.y - 0.1, camera.position.z, 0.5);
      }
    }

    // ---- threat sensing: fear and the recorder's carrier meter
    camera.getWorldDirection(forward);
    let threatDistance: number | null = null;
    let sight = false;
    let bearing = 0;
    let signal = 0;
    const listenerHere = !!body?.active;
    if (listenerHere && body) body.headPosition(liveThreat);
    const threatPos = listenerHere ? liveThreat : threat;
    if (threatPos && (listenerHere || threatOn)) {
      toThreat.copy(threatPos).sub(camera.position);
      threatDistance = toThreat.length();
      toThreat.multiplyScalar(1 / threatDistance);
      const hit = physics.castRay(camera.position, toThreat, threatDistance);
      sight = hit === null || hit > threatDistance - 0.5;
      bearing = Math.atan2(toThreat.x * forward.z - toThreat.z * forward.x, toThreat.x * forward.x + toThreat.z * forward.z) * -1;
      signal = Math.max(0, 1 - threatDistance / TUNING.recorder.range) ** 1.5;
    }
    // a close call: it is bent over the very place you are hiding in, clicking at the vents
    {
      const inSpot = spots.find((sp) => sp.hidden);
      const leaning = !!inSpot && !!body?.active && body.inspecting && Math.hypot(body.position.x - inSpot.position.x, body.position.z - inSpot.position.z) < 1.8;
      if (leaning && inSpot && !closeCall) {
        closeCall = true;
        audio.playEffect('creak', inSpot.position.x, inSpot.position.y, inSpot.position.z, 1.0); // its hand on the door
        if (dread) dread.shock = Math.max(dread.shock, 0.8);
        buzz(40);
      } else if (!leaning) closeCall = false;
      if (leaning) {
        closeShake -= frameDt;
        if (closeShake <= 0) {
          closeShake = 0.5 + Math.random() * 0.6;
          player.shake(0.0035, 0.35);
        }
      }
    }
    fear.update(frameDt, threatDistance, sight);
    dread?.update(frameDt, { flashlightOn: flashlight.on, hidden, fear: fear.value, surface, quiet: listenerHere });
    const stress = dying > 0 ? 1 : Math.min(1, Math.max(fear.value, (dread?.shock ?? 0) * 0.85));
    if (dying > 0) deathFrame(frameDt);
    aiDebug.update(body, noise.events, noise.time);
    post.setStress(stress);
    audio.setMuffle(stress * 0.7);
    audio.updateHeartbeat(frameDt, fear.heartbeatBpm + (dread?.shock ?? 0) * 40, Math.max(stress, hidden ? 0.25 : 0));
    beatClock += (frameDt * fear.heartbeatBpm) / 60;
    if (beatClock >= 1) {
      beatClock -= 1;
      if (fear.value > 0.6) buzz(18);
    }
    audio.setCarrier(recorderRaised * signal);
    // ---- adaptive music follows what the creature is doing
    {
      const st = body?.active && dying === 0 ? brain?.state : undefined;
      const near = threatDistance !== null && threatDistance < 16;
      audio.setMusic({
        unease: brain?.ambush ? 0 : st === 'SUSPICIOUS' || st === 'INVESTIGATE' || st === 'LURE' ? 1 : st === 'SEARCH' ? 0.6 : st === 'PATROL' && near ? 0.45 : 0,
        pulse: st === 'SEARCH' || st === 'STAGGERED' ? 1 : st === 'CHASE' ? 0.5 : 0,
        perc: st === 'CHASE' || st === 'ATTACK' ? 1 : 0,
        riser: st === 'CHASE' || st === 'ATTACK' ? 1 : 0,
      });
    }
    hud.setRecorder(0, bearing, signal); // the gauge is on the recorder itself now
    recorder.update(frameDt, closeUp.active || inspector.open ? 0 : recorderRaised, bearing, signal, overlays.tapePlaying && !closeUp.active && dying === 0);

    // ---- world
    flashlight.update(frameDt, canvas.height);
    glints.update(frameDt, camera.position, forward, flashlight.on && flashlight.brightness > 0.3 && !inspector.open);
    atmosphere?.update(frameDt, canvas.height);
    exterior?.update(frameDt, canvas.height);
    if (baked) {
      baked.updateVisibility(player.position.x, player.position.z, (id) => (doors.find((d) => d.id === id)?.openness ?? 0) > 0.01);
      // mains lights struggle when it is near
      const near = body?.active ? Math.hypot(body.position.x - player.position.x, body.position.z - player.position.z) : 99;
      baked.interference = damp(baked.interference, near < 7 ? 1 - near / 7 : 0, 3, frameDt);
      baked.update(frameDt);
    }
    noise.update(frameDt);
    hud.setNoise(breath.holding ? 0 : noise.currentRadius());
    hud.setLight(charge.fraction, charge.winding ? charge.windProgress : 0, flashlight.on);
    hud.update(frameDt);

    // ---- the floor script's glow, in the shared light
    {
      const glow = floors[currentFloor]?.glow;
      scriptLight.intensity = glow ? glow.intensity : 0;
      if (glow) {
        scriptLight.position.copy(glow.position);
        scriptLight.color.copy(glow.color);
        scriptLight.distance = glow.distance;
      }
    }

    // ---- checkpoints: entering a new area saves
    cpTimer -= frameDt;
    if (cpTimer <= 0 && !hidden) {
      cpTimer = 0.25;
      const p = player.position;
      const cp = checkpoints.find((c) => p.x >= c.min[0]! && p.x <= c.max[0]! && p.z >= c.min[2]! && p.z <= c.max[2]! && p.y >= c.min[1]! - 0.2 && p.y <= c.max[1]!);
      if (cp && cp.id !== checkpoint) {
        checkpoint = cp.id;
        saveNow();
        hud.toast(t('hud.checkpoint'));
      }
    }

    // ---- camera optics
    const viewDist = physics.castRay(camera.position, forward, AD.maxFocus) ?? AD.maxFocus;
    if (inspector.open) post.setFocusTarget(inspector.focusDistance, frameDt, 0.15);
    else if (closeUp.active) post.setFocusTarget(closeUp.focus, frameDt, 0.15);
    else post.setFocusTarget(viewDist, frameDt);
    // the eye (and a camera) stops down when the torch lands on something close, so a wall at arm's
    // length is readable instead of a white disc, while the beam still reaches down a corridor
    const AA = TUNING.post.adaptation;
    // torchlight on a surface falls off with the square of its distance; the adaptation follows that
    const stopDown = flashlight.on && !inspector.open ? THREE.MathUtils.clamp((viewDist / AA.nearTo) ** 1.6, AA.nearFloor, 1) : 1;
    const adapt = baseExposure * (flashlight.on ? AA.lightOn : AA.lightOff) * stopDown;
    gl.toneMappingExposure = damp(gl.toneMappingExposure, adapt, AA.rate, frameDt);
  };

  // ---------------------------------------------------------------- title screen, pause, settings
  /** 'title': the menu over a slow shot of the building; 'playing': the game. ?new=1 or ?play=1 skip the title. */
  let mode: 'title' | 'playing' | 'cinema' = params.has('new') || params.has('play') ? 'playing' : 'title';
  const buzz = (pattern: number | number[]): void => {
    // browsers refuse (and log an error) until the page has been tapped
    const active = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive ?? false;
    if (settings.data.haptics && active && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  };
  const applySetting = (key: keyof SettingsData | 'all'): void => {
    const sd = settings.data;
    if (key === 'all' || key === 'difficulty') {
      if (brain) brain.difficulty = TUNING.difficulty[sd.difficulty];
    }
    if (key === 'quality') quality.init(sd.quality === 'auto' ? undefined : sd.quality);
    if (key === 'all' || key === 'volMaster') audio.setVolume('master', sd.volMaster);
    if (key === 'all' || key === 'volMusic') audio.setVolume('music', sd.volMusic);
    if (key === 'all' || key === 'volSfx') audio.setVolume('sfx', sd.volSfx);
    if (key === 'all' || key === 'volVoice') audio.setVolume('voice', sd.volVoice);
    if (key === 'all' || key === 'subtitleScale') overlays.setSubtitleScale(sd.subtitleScale);
    if (key === 'all' || key === 'touchOpacity') touch.root.style.setProperty('--touch-opacity', String(sd.touchOpacity));
    if (key === 'all' || key === 'reduceFlashing') {
      for (const id of FLOORS) {
        const r = floors[id]?.room;
        if (r) r.reduceFlashing = sd.reduceFlashing;
      }
      if (dread) dread.reduceFlashing = sd.reduceFlashing;
    }
  };
  const chapterList = (): ChapterInfo[] => {
    const done = new Set([...lastSave.chaptersCompleted, ...completedChapters]);
    const entry = (id: string, before: string | null): ChapterInfo => {
      const built = levelBuilt(id);
      const open = built && (before === null || done.has(before) || lastSave.flags[`visited:${id}`] === true || debug);
      const note = !built ? t('chapter.notBuilt') : !open ? t('chapter.locked') : done.has(id) ? t('chapter.completed') : t('chapter.available');
      return { id, title: t(`chapter.${id}` as StringKey), available: open, note };
    };
    return [entry('ch1', null), entry('ch2', 'ch1'), entry('ch3', 'ch2'), entry('ch4', 'ch3')];
  };
  /** Clear everything the Listener and the cinematics are doing. */
  const quietWorld = (): void => {
    resetCinematics();
    brain?.reset();
    body?.setActive(false);
    creatureVoice.update(0, null, null, false); // its breath stops with it
    director.reset();
    pendingNoise.length = 0;
    follow = null;
    dying = 0;
    fadeTarget = 0;
    player.controlLocked = false;
    player.cinematicLock = false;
    overlays.setLetterbox(false);
  };
  const enterPlay = (): void => {
    menus.show('none');
    hud.setVisible(true);
    mode = 'playing';
    paused = false;
    ended = false;
    touch.setVisible(useTouch);
    hud.setFade(0);
    audio.setSuspended(false);
  };
  const pauseGame = (): void => {
    paused = true;
    menus.pauseInfo = { chapter: t(`chapter.${currentFloor}` as StringKey), objective: overlays.objectiveText };
    // what the story has told you so far, in plain words
    const known: StringKey[] = ['journal.1'];
    if (flags.sawBadge === true) known.push('journal.2');
    if (flags['ch2.code'] === true) known.push('journal.3');
    if (flags['ch3.heardT13'] === true) known.push('journal.4');
    if (flags['ch4.heardT16'] === true) known.push('journal.5');
    menus.journal = known.map((k) => t(k));
    input.releaseAll();
    if (document.pointerLockElement) document.exitPointerLock();
    audio.setSuspended(true);
    menus.show('pause');
    bus.emit('game:pause', { paused: true });
  };
  const resume = (): void => {
    paused = false;
    menus.show('none');
    audio.setSuspended(false);
    bus.emit('game:pause', { paused: false });
  };
  function quitToTitle(): void {
    quietWorld();
    mode = 'title';
    paused = false;
    flashlightWanted = false;
    touch.setVisible(false);
    hud.setVisible(false);
    overlays.setObjective('');
    const saved = saves.load();
    menus.hasSave = saved.status === 'ok';
    menus.saveInfo = saved.status === 'ok' ? saveLabel(saved.data) : '';
    menus.chapters = chapterList();
    menus.show('title');
    audio.setSuspended(false);
  }
  /** "Saved: ..." on the title: the floor the save is on */
  function saveLabel(d: SaveData): string {
    const fl = isFloor(d.flags.floor) ? d.flags.floor : isFloor(d.chapter) ? d.chapter : 'ch1';
    return t(`chapter.${fl}` as StringKey);
  }
  new Cursor();
  const menus = new Menus(ui, settings, {
    continueGame: () => {
      // after the end, the floors' scripts start clean: load the save into a fresh page
      if (ended) {
        location.search = `?play${params.has('debug') ? '&debug' : ''}`;
        return;
      }
      const res = saves.load();
      quietWorld();
      enterPlay();
      if (res.status === 'ok' && (res.data.chapter === chapter || res.data.chapter === 'ch1')) void applySave(res.data).then(startIntro);
      else startIntro();
    },
    newGame: (id) => {
      // a new game is a fresh page, so every floor's script starts clean; what was finished carries over
      const dbg = params.has('debug') ? '&debug' : '';
      if (isFloor(id) && id !== 'ch1') {
        // further down the building, with the floors above it done
        location.search = `?chapter=${id}&play${dbg}`;
        return;
      }
      saves.save({ ...freshSave(chapter, floorEnts.ch1.checkpoints?.[0]?.id ?? 'start'), seenSequences: [...sequencer.seen], chaptersCompleted: [...completedChapters] });
      location.search = `?play${dbg}`;
    },
    resume,
    restartCheckpoint: () => {
      resume();
      reloadCheckpoint();
    },
    quitToTitle,
    applySettings: (key) => applySetting(key),
  });
  menus.hasSave = loaded.status === 'ok';
  menus.saveInfo = loaded.status === 'ok' ? saveLabel(loaded.data) : '';
  menus.chapters = chapterList();
  applySetting('all');
  if (mode === 'title') {
    touch.setVisible(false);
    hud.setVisible(false);
  }

  // the title shot: inside the open office, torch on, the view drifting across the moonlit window
  let titleTime = 0;
  const titleFrame = (frameDt: number, alpha: number): void => {
    titleTime += frameDt;
    const shot = floors[currentFloor]?.ents.points?.titleCamera ?? [1.4, 0, 2.2];
    player.teleport({ x: shot[0] ?? 0, y: LAYOUT[currentFloor][1] + 0.05, z: shot[2] ?? 0, yawDeg: 0 });
    player.cinematicLock = true;
    input.consumeLook(lookSink);
    player.yaw = Math.PI + 0.25 + Math.sin(titleTime * 0.11) * 0.45; // facing the moonlit window
    player.pitch = -0.14 + Math.sin(titleTime * 0.07) * 0.05;
    player.frameUpdate(frameDt, alpha);
    flashlight.on = true;
    flashlight.brightness = 0.8;
    flashlight.setHeld(false);
    flashlight.update(frameDt, canvas.height);
    atmosphere?.update(frameDt, canvas.height);
    exterior?.update(frameDt, canvas.height);
    baked?.update(frameDt);
    baked?.updateVisibility(player.position.x, player.position.z, () => true);
    post.setFocusTarget(physics.castRay(camera.position, forward, AD.maxFocus) ?? AD.maxFocus, frameDt);
    gl.toneMappingExposure = damp(gl.toneMappingExposure, baseExposure, 1, frameDt);
    audio.setMusic({ unease: 0.35, pulse: 0, perc: 0, riser: 0 });
  };

  let cineSkipHeld = 0;
  let pointerHeld = false;
  window.addEventListener('pointerdown', () => (pointerHeld = true));
  window.addEventListener('pointerup', () => (pointerHeld = false));
  window.addEventListener('pointercancel', () => (pointerHeld = false));
  const cinemaFrame = (frameDt: number): void => {
    overlays.update(frameDt);
    sequencer.update(frameDt);
    if (mode !== 'cinema') return; // the film just ended
    const canSkip = !!sequencer.playing && sequencer.canSkip;
    overlays.setSkipHint(canSkip);
    if (canSkip) {
      cineSkipHeld = input.isHeld('interact') || pointerHeld ? cineSkipHeld + frameDt : 0;
      if (cineSkipHeld > 0.8) {
        cineSkipHeld = 0;
        overlays.stopTape();
        sequencer.skip();
        return;
      }
    }
    cinematic.update(frameDt, canvas.height);
    flashlight.on = cinematic.torch;
    flashlight.brightness = cinematic.torchLevel;
    flashlight.winding = false;
    flashlight.setHeld(cinematic.torch);
    flashlight.update(frameDt, canvas.height);
    atmosphere?.update(frameDt, canvas.height);
    exterior?.update(frameDt, canvas.height);
    baked?.update(frameDt);
    baked?.updateVisibility(camera.position.x, camera.position.z, () => true);
    post.setFocusTarget(cinematic.focus, frameDt, 0.15);
    gl.toneMappingExposure = damp(gl.toneMappingExposure, baseExposure * cinematic.exposure, 2, frameDt);
  };

  const loop = new GameLoop(TUNING.sim.hz, TUNING.sim.maxSubSteps, {
    fixedUpdate: (dt) => {
      if (paused || mode !== 'playing') return;
      player.fixedUpdate(dt);
      for (const d of doors) d.fixedUpdate(dt, player);
      stepListener(dt);
      physics.step();
    },
    frame: (frameDt, alpha) => {
      gl.info.reset();
      input.poll(frameDt);
      if (input.consumePressed('pause')) {
        if (overlays.modalOpen) overlays.closeModal();
        else if (closeUp.active) closeUp.exit();
        else if (inspector.mode === 'read') inspector.close();
        else if (readingWall) readingWall = null;
        else if (mode === 'playing') {
          if (paused) resume();
          else pauseGame();
        }
      }
      if (input.consumePressed('debug')) perf.toggle();
      if (mode === 'title') titleFrame(frameDt, alpha);
      else if (mode === 'cinema') cinemaFrame(frameDt);
      else if (!paused) gameFrame(frameDt, alpha);
      fade = damp(fade, fadeTarget, fadeRate, frameDt);
      loop.timeScale = damp(loop.timeScale, timeTarget, timeRate, frameDt / Math.max(0.05, loop.timeScale));
      hud.setFade(fade);
      overlays.setFade(mode === 'cinema' ? fade : 0);
      if (camera.aspect !== renderer.aspect) {
        camera.aspect = renderer.aspect;
        camera.updateProjectionMatrix();
      }
      camera.getWorldDirection(forward);
      up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      audio.updateListener(camera, forward, up);
      post.render(frameDt);
      quality.onFrame(frameDt * 1000);
      perf.update(frameDt, {
        quality: quality.current + (quality.benchmarking ? ' (benchmark)' : ''),
        renderScale: renderer.scale,
        player: `${player.position.x.toFixed(1)}, ${player.position.y.toFixed(2)}, ${player.position.z.toFixed(1)}  ${player.speed.toFixed(1)} m/s  fear ${fear.value.toFixed(2)} dread ${(dread?.level ?? 0).toFixed(2)}  L:${brain ? `${brain.state} ${brain.awareness.toFixed(2)}${body?.active ? '' : ' (away)'}` : 'off'}`,
      });
      refreshMessage();
    },
  });

  // App pause/resume: stop simulating, rendering and audio while hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      loop.stop();
      input.releaseAll();
      audio.setSuspended(true);
    } else {
      if (!paused) audio.setSuspended(false);
      loop.start();
    }
  });

  if (debug) {
    // Development keys: T threat stand-in, L reload checkpoint, N new game, G show the figure, H next dread event
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyT') threatOn = !threatOn;
      else if (e.code === 'KeyL') reloadCheckpoint();
      else if (e.code === 'KeyN') {
        saves.clear();
        location.search = '';
      } else if (e.code === 'KeyG' && dread) dread.forceNext = 'figure';
      else if (e.code === 'KeyH' && dread) dread.forceNext = 'follow';
      else if (e.code === 'KeyB') aiDebug.visible = !aiDebug.visible; // path and noise rings
      else if (e.code === 'KeyJ') director.awayTimer = 0; // bring the Listener in now
      else if (e.code === 'KeyP' && flags.power !== true) powerOn(); // skip to power on
    });
    // Handle for manual and automated testing in dev builds only.
    (window as unknown as { __game: unknown }).__game = {
      bus, settings, renderer, quality, input, physics, scene, camera, player, perf, loop, flashlight, post, audio,
      noise, inventory, charge, fear, breath, interaction, hud, saves, doors, pickups, spots, dread, collected,
      reloadCheckpoint, saveNow, makeSave, inspector, brain, body, grid, director, aiDebug, overlays, flags, fixtures, powerOn, endChapter, fuseCount, sequencer, storyEvent, menus,
      getMode: () => mode,
      cinematic,
      /** dev: hold the film on one shot, faded in */
      cineShot: (name: string) => {
        sequencer.cancel();
        fade = 0;
        fadeTarget = 0;
        cinematic.play(name);
      },
      isDying: () => dying > 0,
      setThreat: (on: boolean) => (threatOn = on),
      setTorch: (on: boolean) => (flashlightWanted = on),
      getCheckpoint: () => checkpoint,
      floors,
      travel,
      ensureFloor,
      getFloor: () => currentFloor,
      getRoom: () => baked,
      huntTo,
      closeUp,
    };
  }

  // --- pre-warm: compile every material and upload every texture now, while loading, so nothing
  // stalls the first time it appears (the creature, a close-up's props, the recorder, a room behind
  // a door). Hidden things are shown for the compile and hidden again.
  await recorderReady;
  {
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible && !(o as THREE.Light).isLight) {
        hidden.push(o);
        o.visible = true;
      }
    });
    try {
      const textures = new Set<THREE.Texture>();
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
          for (const v of Object.values(mat)) if ((v as THREE.Texture | null)?.isTexture) textures.add(v as THREE.Texture);
        }
      });
      for (const tex of textures) gl.initTexture(tex);
      await gl.compileAsync(scene, camera);
    } catch (err) {
      console.warn('Shader pre-warm failed; materials will compile on first sight', err);
    }
    for (const o of hidden) o.visible = false;
  }
  // the synthesised effects are made the first time each plays: make them all now, a few at a time
  audio.whenReady(() => {
    const names: EffectName[] = ['switch', 'pickup', 'tick', 'ratchet', 'doorOpen', 'doorSlow', 'doorSlam', 'lockerIn', 'static', 'sting', 'scrape', 'swell', 'creak', 'drip', 'knock', 'stepHeavy', 'exhale', 'whisper', 'heartbeat', 'tinnitus', 'musicBox', 'phone'];
    let i = 0;
    const floors: Surface[] = ['lino', 'concrete', 'water', 'metal', 'wood', 'carpet', 'snow'];
    const next = (): void => {
      const n = names[i++];
      if (n) audio.effect(n);
      else {
        // footsteps too, one floor at a time, silently
        const f = floors[i - names.length - 1];
        if (!f) return;
        audio.footstep(f, 0, -500, 0, 0);
      }
      window.setTimeout(next, 50);
    };
    window.setTimeout(next, 300);
  });

  loop.start();
  if (params.has('chapter')) {
    // started at a floor: a reload goes on from the save, not from that floor's door again
    params.delete('chapter');
    const q = [...params].map(([k, v]) => (v ? `${k}=${encodeURIComponent(v)}` : k)).join('&');
    history.replaceState(null, '', `${location.pathname}${q ? `?${q}` : ''}`);
  }
  if (mode === 'playing') startIntro();
  else menus.show(settings.data.seenHeadphones ? 'title' : 'headphones');
  // the floors either side load in the background
  window.setTimeout(() => preloadAround(currentFloor), 2500);
}

boot().catch((err: unknown) => {
  console.error('Boot failed', err);
  const el = document.createElement('div');
  el.className = 'overlay-msg';
  el.textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
  document.getElementById('ui')?.append(el);
});
