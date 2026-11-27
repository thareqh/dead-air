import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { damp, TUNING, type Disposable } from '../engine/core';
import type { QualityPreset } from '../engine/Quality';

const F = TUNING.flashlight;

/**
 * The hand torch: one shadow-casting spot light with a cookie texture for a
 * believable beam pattern, plus a faint additive cone for the beam in fog.
 * It trails the camera slightly, like a hand would.
 *
 * M2 scope: on/off only. Charge, dimming and winding arrive with M3.
 */
export class Flashlight implements Disposable {
  readonly light: THREE.SpotLight;
  private readonly rig = new THREE.Group();
  private readonly cone: THREE.Mesh;
  private readonly cookie: THREE.CanvasTexture;
  private readonly aim = new THREE.Quaternion();
  private readonly offset = new THREE.Vector3();
  private level = 0;
  private readonly dust: THREE.Points;
  private time = 0;
  on = false;
  /** 0..1 from the charge system: dims as the wind-up runs down. */
  brightness = 1;
  /** the crank is being turned (animates the held torch) */
  winding = false;
  private readonly torch = new THREE.Group();
  private readonly crank = new THREE.Group();
  private readonly lens: THREE.MeshBasicMaterial;
  private readonly fill = new THREE.PointLight('#ffe2c0', 0.05, 0.45, 2);
  private readonly torchOwned: Array<{ dispose(): void }> = [];
  private handModel: THREE.Object3D | null = null;
  private crankAngle = 0;
  private bob = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    this.cookie = makeCookie();
    this.light = new THREE.SpotLight(F.color, 0, F.range, (F.angleDeg * Math.PI) / 180, F.penumbra, 2);
    this.light.map = this.cookie;
    this.light.shadow.bias = -0.0015;
    this.light.shadow.normalBias = 0.02;
    this.light.shadow.camera.near = 0.08;
    this.light.shadow.camera.far = F.range;
    this.light.position.set(0, 0, 0);
    this.light.target.position.set(0, 0, -1);
    this.rig.add(this.light, this.light.target);

    // Beam volume: open cone, apex at the lamp, lit from inside.
    const length = F.cone.length;
    const radius = Math.tan((F.angleDeg * Math.PI) / 180) * length;
    const geo = new THREE.ConeGeometry(radius, length, 24, 1, true);
    geo.translate(0, -length / 2, 0); // apex at origin
    geo.rotateX(-Math.PI / 2); // axis along -Z... apex at origin, opening toward -Z
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(F.color) }, uLevel: { value: 0 }, uLength: { value: length } },
      vertexShader: /* glsl */ `
        varying vec3 vLocal; varying vec3 vView; varying vec3 vN;
        void main() {
          vLocal = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vView = -mv.xyz; vN = normalMatrix * normal;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uLevel; uniform float uLength;
        varying vec3 vLocal; varying vec3 vView; varying vec3 vN;
        void main() {
          float t = clamp(-vLocal.z / uLength, 0.0, 1.0);
          float along = smoothstep(0.0, 0.08, t) * pow(1.0 - t, 2.0);
          float rim = pow(abs(dot(normalize(vN), normalize(vView))), 1.5);
          gl_FragColor = vec4(uColor * along * rim * uLevel, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.cone = new THREE.Mesh(geo, mat);
    this.cone.renderOrder = 12;
    this.cone.frustumCulled = false;
    this.rig.add(this.cone);
    // Dust caught in the beam: points scattered through the cone, visible only while the light is on.
    const D = F.dust;
    const pos = new Float32Array(D.count * 3);
    const seed = new Float32Array(D.count);
    const spread = Math.tan((F.angleDeg * Math.PI) / 180) * 0.8;
    for (let i = 0; i < D.count; i++) {
      const z = 0.35 + Math.random() ** 0.7 * D.length;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * spread * z;
      pos.set([Math.cos(a) * r, Math.sin(a) * r, -z], i * 3);
      seed[i] = Math.random();
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const dustMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPx: { value: 400 }, uSize: { value: D.size }, uLevel: { value: 0 }, uColor: { value: new THREE.Color(F.color) }, uLength: { value: D.length } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime, uPx, uSize, uLength;
        varying float vFade;
        void main() {
          float ph = aSeed * 6.2831;
          vec3 p = position + vec3(sin(uTime * 0.31 + ph), cos(uTime * 0.23 + ph * 1.7), sin(uTime * 0.19 + ph * 2.3)) * 0.05;
          vFade = smoothstep(0.25, 0.7, -p.z) * (1.0 - smoothstep(uLength * 0.6, uLength, -p.z)) * (0.5 + 0.5 * sin(uTime * (0.7 + aSeed) + ph * 3.0));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uSize * (0.5 + aSeed) * uPx * projectionMatrix[1][1] * 0.5 / -mv.z, 1.0, 14.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uLevel; varying float vFade;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(uColor * smoothstep(1.0, 0.1, r) * vFade * uLevel, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dust = new THREE.Points(dustGeo, dustMat);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 13;
    this.rig.add(this.dust);
    // The torch in Mara's hand: a dented wind-up lamp, lens forward (-Z), crank on the right side.
    const body = new THREE.MeshStandardMaterial({ color: '#1d2021', roughness: 0.55, metalness: 0.2 });
    const metal = new THREE.MeshStandardMaterial({ color: '#5d5a52', roughness: 0.35, metalness: 0.85 });
    this.lens = new THREE.MeshBasicMaterial({ color: '#000000', fog: false });
    const parts = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => {
      const g = mergeGeometries(list, false) ?? new THREE.BufferGeometry();
      for (const p of list) p.dispose();
      return g;
    };
    const along = (g: THREE.BufferGeometry, z: number): THREE.BufferGeometry => g.rotateX(Math.PI / 2).translate(0, 0, z);
    const bodyGeo = parts([
      along(new THREE.CylinderGeometry(0.019, 0.021, 0.13, 18), 0.03), // grip
      along(new THREE.CylinderGeometry(0.028, 0.02, 0.045, 18), -0.055), // flared head
      along(new THREE.TorusGeometry(0.0285, 0.0035, 6, 18).rotateX(Math.PI / 2), -0.078), // bezel lip
      ...[0, 1, 2, 3].map((k) => along(new THREE.TorusGeometry(0.0205, 0.0018, 4, 16).rotateX(Math.PI / 2), 0.0 + k * 0.022)), // grip rings
    ]);
    const metalGeo = parts([
      along(new THREE.CylinderGeometry(0.0285, 0.0285, 0.006, 18), -0.079), // bezel
      new THREE.BoxGeometry(0.012, 0.03, 0.05).translate(0.022, 0, 0.02), // crank housing
    ]);
    const lensGeo = along(new THREE.CircleGeometry(0.024, 18).rotateX(-Math.PI / 2), -0.0825).rotateX(0);
    const crankGeo = parts([
      new THREE.BoxGeometry(0.004, 0.045, 0.007).translate(0, -0.02, 0),
      new THREE.CylinderGeometry(0.004, 0.004, 0.02, 8).rotateZ(Math.PI / 2).translate(0.01, -0.04, 0),
    ]);
    for (const [g, m] of [[bodyGeo, body], [metalGeo, metal], [lensGeo, this.lens]] as const) {
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = 20;
      this.torch.add(mesh);
    }
    const crankMesh = new THREE.Mesh(crankGeo, metal);
    this.crank.position.set(0.03, 0, 0.02);
    this.crank.add(crankMesh);
    this.torch.add(this.crank);
    this.torch.position.set(0, -0.012, 0.09); // held just behind the light's origin
    // a faint fill so the torch reads against the dark (games light the hands; nothing in the room would)
    // (it hangs off the rig, not the torch: hiding the torch must not hide a light, see setHeld)
    this.fill.position.set(-0.06, 0.058, 0.13);
    this.rig.add(this.fill);
    this.torchOwned.push(this.fill);
    this.torch.traverse((o) => (o.frustumCulled = false));
    this.rig.add(this.torch);
    this.torchOwned.push(body, metal, this.lens, bodyGeo, metalGeo, lensGeo, crankGeo);
    void this.loadHand();
    this.rig.name = 'flashlight';
    scene.add(this.rig);
  }

  /**
   * Mara's hand around the grip, and her coat sleeve (tools/blender/make_hand.py). It is built in
   * the grip's own frame, so it only needs placing along the torch and turning about it.
   */
  private async loadHand(): Promise<void> {
    const dir = `${import.meta.env.BASE_URL}assets/models/hand/`;
    try {
      const tex = new THREE.TextureLoader();
      const load = async (name: string, srgb: boolean): Promise<THREE.Texture> => {
        const t = await tex.loadAsync(dir + name);
        t.flipY = false; // glTF UVs
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = 4;
        this.torchOwned.push(t);
        return t;
      };
      const [gltf, skinMap, skinNormal, skinRough, clothMap, clothNormal] = await Promise.all([
        new GLTFLoader().loadAsync(dir + 'hand.glb'),
        load('hand_albedo.jpg', true),
        load('hand_normal.jpg', false),
        load('hand_rough.jpg', false),
        load('sleeve_albedo.jpg', true),
        load('sleeve_normal.jpg', false),
      ]);
      // a touch darker than the bake: it sits in a dark room, lit only by spill from the torch
      const skin = new THREE.MeshStandardMaterial({ map: skinMap, normalMap: skinNormal, roughnessMap: skinRough, roughness: 1, metalness: 0, color: '#9c8f88' });
      const cloth = new THREE.MeshStandardMaterial({ map: clothMap, normalMap: clothNormal, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
      this.torchOwned.push(skin, cloth);
      const hand = gltf.scene;
      hand.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        (mesh.material as THREE.Material).dispose();
        mesh.material = mesh.name.toLowerCase().includes('sleeve') ? cloth : skin;
        mesh.renderOrder = 20;
        mesh.frustumCulled = false;
        this.torchOwned.push(mesh.geometry);
      });
      const H = F.handModel;
      hand.position.set(0, 0, H.along);
      hand.rotation.set(0, 0, (H.rollDeg * Math.PI) / 180);
      hand.scale.setScalar(H.scale);
      this.handModel = hand;
      this.torch.add(hand);
    } catch {
      // the torch still works without the hand
    }
  }

  /** dev: turn the hand about the grip to judge the pose */
  setHandRoll(deg: number): void {
    if (this.handModel) this.handModel.rotation.z = (deg * Math.PI) / 180;
  }

  toggle(): void {
    this.on = !this.on;
  }

  applyQuality(preset: QualityPreset): void {
    const shadows = preset.shadows !== 'none';
    this.light.castShadow = shadows;
    if (shadows && this.light.shadow.mapSize.x !== preset.shadowMapSize) {
      this.light.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      this.light.shadow.map?.dispose();
      this.light.shadow.map = null;
    }
    // three.js only applies a spot light cookie when the light casts shadows.
    this.light.penumbra = shadows ? F.penumbra : 0.6;
  }

  /** `pixelHeight` is the drawing-buffer height, used to size the dust sprites. */
  /** Hide or show the torch in hand (hidden inside lockers and on the title screen). */
  setHeld(visible: boolean): void {
    this.torch.visible = visible;
    this.fill.intensity = visible ? 0.05 : 0;
  }

  update(frameDt: number, pixelHeight: number): void {
    // the held torch: lens glows with the bulb; winding turns the crank and jolts the hand
    this.lens.color.setRGB(1.0 * this.level * this.brightness, 0.93 * this.level * this.brightness, 0.8 * this.level * this.brightness);
    if (this.winding) this.crankAngle += frameDt * 11;
    this.crank.rotation.x = this.crankAngle;
    this.bob += frameDt * (this.winding ? 11 : 0);
    this.torch.position.y = -0.012 + (this.winding ? Math.sin(this.bob) * 0.004 : 0);
    this.torch.rotation.z = this.winding ? Math.sin(this.bob) * 0.06 : 0;
    this.time += frameDt;
    const du = (this.dust.material as THREE.ShaderMaterial).uniforms;
    du.uTime!.value = this.time;
    du.uPx!.value = pixelHeight;
    du.uLevel!.value = this.level * this.brightness * 0.9;
    this.dust.visible = this.level > 0.01;
    // Hand position: lower right of the view. Orientation lags behind the head.
    this.offset.set(F.hand.x, F.hand.y, F.hand.z).applyQuaternion(this.camera.quaternion);
    this.rig.position.copy(this.camera.position).add(this.offset);
    this.aim.slerp(this.camera.quaternion, 1 - Math.exp(-F.followRate * frameDt));
    this.rig.quaternion.copy(this.aim);

    this.level = damp(this.level, this.on ? 1 : 0, F.switchRate, frameDt);
    this.light.intensity = F.intensity * this.level * this.brightness;
    // The light itself always stays in the scene: switching a light's visibility changes the light
    // count, and every material in the level is recompiled (a visible freeze). Dark, it is just
    // zero intensity, and its shadow map stops being redrawn.
    const lit = this.level > 0.01;
    this.light.shadow.autoUpdate = lit;
    this.cone.visible = lit;
    (this.cone.material as THREE.ShaderMaterial).uniforms.uLevel!.value = this.level * this.brightness * F.cone.strength;
  }

  dispose(): void {
    for (const o of this.torchOwned) o.dispose();
    this.scene.remove(this.rig);
    this.light.dispose();
    this.cookie.dispose();
    this.dust.geometry.dispose();
    (this.dust.material as THREE.Material).dispose();
    this.cone.geometry.dispose();
    (this.cone.material as THREE.Material).dispose();
  }
}

/** Procedural beam pattern: hot centre, soft body, a faint ring and slight unevenness. */
function makeCookie(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    const c = size / 2;
    const body = ctx.createRadialGradient(c, c, 0, c, c, c);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.22, '#e8e8e8');
    body.addColorStop(0.5, '#8f8f8f');
    body.addColorStop(0.8, '#3a3a3a');
    body.addColorStop(0.97, '#101010');
    body.addColorStop(1, '#000000');
    ctx.fillStyle = body;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    // off-centre filament smear and a couple of dark flaws in the lens
    const smear = ctx.createRadialGradient(c * 1.12, c * 0.93, 0, c * 1.12, c * 0.93, c * 0.35);
    smear.addColorStop(0, 'rgba(255,255,255,0.18)');
    smear.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = smear;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(c * 0.72, c * 1.2, 9, 5, 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(c * 1.3, c * 1.35, 4, 7, -0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
