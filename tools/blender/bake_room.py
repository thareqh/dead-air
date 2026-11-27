"""Build, light and bake a room in Blender, then export it for the game.

Run (from the project root):
  blender -b -P tools/blender/bake_room.py -- lookdev [--fast]

Input : src/data/levels/<id>.json (the same file the game reads)
Output: public/assets/rooms/<id>.glb            geometry, UV0 = textures, UV1 = lightmap
        public/assets/rooms/<id>_arch.png       lightmap for the architecture
        public/assets/rooms/<id>_props.png      lightmap for the furniture
        public/assets/rooms/<id>.json           material manifest for the furniture

What Blender adds over the in-game procedural builder:
  - bevelled edges and smooth-shaded cylinders, so edges catch the light
  - slightly uneven plaster on walls and ceiling
  - simplified (decimated) versions of the heavy furniture models
  - lighting path traced by Cycles, including soft shadows on the furniture
  - grime: a procedural dirt layer multiplied into the lightmap

Lightmap encoding matches the game: value = sRGB(irradiance / emax).
Coordinates: the game is Y-up, Blender is Z-up. game (x, y, z) -> blender (x, -z, y).
"""
import json
import math
import os
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
LEVEL = next((a for a in argv if not a.startswith('--')), 'lookdev')
FAST = '--fast' in argv
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'assets', 'rooms')
os.makedirs(OUT, exist_ok=True)
room = json.load(open(os.path.join(ROOT, 'src', 'data', 'levels', LEVEL + '.json'), encoding='utf-8'))
T0 = time.time()

# Windows refuses paths over 260 characters. If the project sits in a deeply nested folder,
# read the models through a short directory junction in the temp folder (a link, not a copy).
MODEL_ROOT = os.path.join(ROOT, 'public', 'assets', 'models')
JUNCTION = None
if os.name == 'nt' and len(MODEL_ROOT) > 150:
    import subprocess
    import tempfile
    JUNCTION = os.path.join(tempfile.gettempdir(), 'deadair_models')
    if os.path.lexists(JUNCTION):
        os.rmdir(JUNCTION)  # removes the link only, never the target's contents
    subprocess.run(['cmd', '/c', 'mklink', '/J', JUNCTION, MODEL_ROOT], check=True, capture_output=True)
    MODEL_ROOT = JUNCTION


def log(msg):
    print('[blender-bake] %6.1fs  %s' % (time.time() - T0, msg), flush=True)


# game -> blender change of basis (a rotation, so handedness and winding are kept)
C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))


def g2b(v):
    return C @ Vector(v)


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(h):
    return [srgb_to_lin(int(h[i:i + 2], 16) / 255) for i in (1, 3, 5)]


# average linear colour of each tiling texture, used only for bounce-light colour
TEX_AVG = {
    'painted_plaster_wall': (0.41, 0.36, 0.36),
    'old_linoleum_flooring_01': (0.44, 0.23, 0.08),
    'wood_table_worn': (0.087, 0.028, 0.007),
    'rusty_metal_02': (0.2, 0.12, 0.08),
    'rusty_painted_metal': (0.15, 0.042, 0.025),
    'peeling_painted_wall': (0.31, 0.15, 0.1),
    'ceiling_interior': (0.4, 0.4, 0.38),
    # drawn for these levels by tools/textures/make_surfaces.py
    'tape_spines': (0.098, 0.075, 0.049),
    'transmitter_panel': (0.041, 0.052, 0.045),
    'painted_steel': (0.081, 0.113, 0.095),
    # Poly Haven scans (CC0)
    'green_metal_rust': (0.05, 0.074, 0.034),
    'concrete_floor_worn_001': (0.093, 0.094, 0.089),
    'hangar_concrete_floor': (0.034, 0.029, 0.026),
    'metal_grate_rusty': (0.223, 0.087, 0.032),
    'concrete_wall_006': (0.106, 0.081, 0.06),
    'dirty_tiles': (0.058, 0.016, 0.005),
}
UNEVEN = {'wallHi', 'wallLo', 'ceiling'}  # surfaces that get plaster unevenness
GRIMY = {'wallHi', 'wallLo', 'ceiling', 'floor', 'metal', 'trim', 'wood'}

# ---------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
device = 'CPU'
for kind in ('OPTIX', 'CUDA'):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == kind
            device = 'GPU'
            log('render device: %s (%s)' % (gpus[0].name, kind))
            break
    except Exception:
        pass
scene.cycles.device = device
scene.cycles.samples = 24 if FAST else 128
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 4
scene.cycles.caustics_reflective = False
scene.cycles.caustics_refractive = False
scene.cycles.sample_clamp_indirect = 1.0
scene.cycles.sample_clamp_direct = 0.0

# ---------------------------------------------------------------- materials
materials = {}


def bake_material(key, colour, grimy):
    """Diffuse stand-in used for lighting, plus an emission branch that paints grime."""
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*colour, 1)
    bsdf.inputs['Roughness'].default_value = 0.9
    m['grimy'] = 1 if grimy else 0
    return m


for key, md in room['materials'].items():
    if 'tex' in md:
        avg = TEX_AVG.get(md['tex'], (0.3, 0.3, 0.3))
        tint = hex_lin(md.get('tint', '#ffffff'))
        col = [avg[i] * tint[i] for i in range(3)]
    else:
        col = hex_lin(md['color'])
    materials[key] = bake_material(key, col, key in GRIMY)

# ---------------------------------------------------------------- architecture
BOX_FACES = [  # normal, u, v, index of half-size along u, v, n  (same table as roomLayout.ts)
    ((1, 0, 0), (0, 0, -1), (0, 1, 0), 2, 1, 0),
    ((-1, 0, 0), (0, 0, 1), (0, 1, 0), 2, 1, 0),
    ((0, 1, 0), (1, 0, 0), (0, 0, -1), 0, 2, 1),
    ((0, -1, 0), (1, 0, 0), (0, 0, 1), 0, 2, 1),
    ((0, 0, 1), (1, 0, 0), (0, 1, 0), 0, 1, 2),
    ((0, 0, -1), (-1, 0, 0), (0, 1, 0), 0, 1, 2),
]
FACE_NAMES = ['px', 'nx', 'py', 'ny', 'pz', 'nz']


def roty(v, deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return Vector((v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c))


arch_bm = bmesh.new()
uv_layer = arch_bm.loops.layers.uv.new('UVMap')
mat_index = {}
arch_materials = []


def slot(key):
    if key not in mat_index:
        mat_index[key] = len(arch_materials)
        arch_materials.append(materials[key])
    return mat_index[key]


def add_geometry(bm_part, key):
    """Append a small bmesh (already in Blender space) to the architecture, with box-projected UVs."""
    scale = room['materials'][key].get('scale', 1.0)
    index = slot(key)
    vmap = {}
    for v in bm_part.verts:
        vmap[v] = arch_bm.verts.new(v.co)
    for f in bm_part.faces:
        try:
            nf = arch_bm.faces.new([vmap[v] for v in f.verts])
        except ValueError:
            continue
        nf.material_index = index
        nf.smooth = f.smooth
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for loop in nf.loops:
            co = loop.vert.co
            if ax == 2:
                uv = (co.x, co.y)
            elif ax == 0:
                uv = (co.y, co.z)
            else:
                uv = (co.x, co.z)
            loop[uv_layer].uv = (uv[0] / scale, uv[1] / scale)


def box_part(prim):
    p = Vector(prim['p'])
    half = [s / 2 for s in prim['s']]
    yaw = prim.get('yaw', 0)
    if 'faces' in prim:
        faces = [FACE_NAMES.index(f) for f in prim['faces']]
    else:
        faces = [0, 1, 2, 4, 5] if p.y - half[1] < 0.005 else [0, 1, 2, 3, 4, 5]
    bm = bmesh.new()
    full = 'faces' not in prim
    uneven = prim['m'] in UNEVEN and len(faces) <= 2
    if full:
        verts = {}
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    verts[(sx, sy, sz)] = bm.verts.new(g2b(p + roty((sx * half[0], sy * half[1], sz * half[2]), yaw)))
    for fi in faces:
        n, u, v, iu, iv, inn = BOX_FACES[fi]
        hu, hv, hn = half[iu], half[iv], half[inn]
        if full:
            quad = []
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                local = [n[k] + u[k] * a + v[k] * b for k in range(3)]
                quad.append(verts[tuple(int(round(x)) for x in local)])
            bm.faces.new(quad)
            continue
        # single faces: a grid, so big plaster surfaces can be made slightly uneven
        step = 0.16
        nu = max(1, int(round(hu * 2 / step))) if uneven and hu * hv > 0.2 else 1
        nv = max(1, int(round(hv * 2 / step))) if uneven and hu * hv > 0.2 else 1
        grid = []
        for j in range(nv + 1):
            row = []
            for i in range(nu + 1):
                a = -1 + 2 * i / nu
                b = -1 + 2 * j / nv
                local = Vector([n[k] * hn + u[k] * a * hu + v[k] * b * hv for k in range(3)])
                world = p + roty(local, yaw)
                if uneven and 0 < i < nu and 0 < j < nv:
                    bump = noise.noise(world * 1.7) * 0.006 + noise.noise(world * 5.3) * 0.0025
                    world = world + roty(n, yaw) * bump
                row.append(bm.verts.new(g2b(world)))
            grid.append(row)
        for j in range(nv):
            for i in range(nu):
                f = bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
                f.smooth = uneven
    if full:
        small = min(prim['s'])
        if small >= 0.018:
            bmesh.ops.bevel(bm, geom=[e for e in bm.edges if len(e.link_faces) == 2],
                            offset=min(0.007, small * 0.22), segments=2, profile=0.5, affect='EDGES')
            for f in bm.faces:
                f.smooth = True
    bm.normal_update()
    return bm


def cyl_part(prim):
    bm = bmesh.new()
    r, h = prim['r'], prim['h']
    segs = 28 if r > 0.04 else 16
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r, depth=h)
    axis = prim.get('axis', 'y')
    if axis == 'x':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, 'Y'))
    elif axis == 'z':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, 'X'))
    if min(r, h) > 0.015:
        rim = [e for e in bm.edges if len(e.link_faces) == 2 and any(len(f.verts) > 4 for f in e.link_faces)]
        bmesh.ops.bevel(bm, geom=rim, offset=min(0.004, r * 0.2), segments=2, profile=0.5, affect='EDGES')
    bmesh.ops.translate(bm, verts=bm.verts, vec=g2b(prim['p']))
    for f in bm.faces:
        f.smooth = True
    bm.normal_update()
    return bm


emissive_lights = []
for prim in room['prims']:
    if prim.get('emissive'):
        emissive_lights.append(prim)
        continue
    if prim['m'] not in materials:
        continue  # 'none' (collision only) and 'proxy' (stand-ins for models, which are real here)
    part = cyl_part(prim) if prim['t'] == 'cyl' else box_part(prim)
    add_geometry(part, prim['m'])
    part.free()

arch_mesh = bpy.data.meshes.new('arch')
arch_bm.normal_update()
arch_bm.to_mesh(arch_mesh)
arch_bm.free()
for m in arch_materials:
    arch_mesh.materials.append(m)
arch = bpy.data.objects.new('arch', arch_mesh)
scene.collection.objects.link(arch)
try:
    arch_mesh.set_sharp_from_angle(angle=math.radians(40))
except Exception as exc:  # older API
    log('set_sharp_from_angle unavailable: %s' % exc)
log('architecture: %d faces' % len(arch_mesh.polygons))

# ---------------------------------------------------------------- furniture models
TARGET_TRIS = int(room.get('modelTriangles', 9000))  # per model; heavier models are decimated to this (small items get much less)
prop_objects = []
manifest = {}


def classify(name):
    low = name.lower()
    for tag, kind in (('_diff', 'diff'), ('_col', 'diff'), ('_nor', 'nor'), ('_arm', 'arm'), ('_emis', 'emis'), ('_emit', 'emis')):
        if tag in low:
            return kind
    return None


for mi, md in enumerate(room.get('models', [])):
    path = os.path.join(MODEL_ROOT, md['id'], md['id'] + '.gltf')
    before = {o.name for o in bpy.data.objects}
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.import_scene.gltf(filepath=path, directory=os.path.dirname(path), files=[{'name': os.path.basename(path)}])
    new_names = [o.name for o in bpy.data.objects if o.name not in before]
    meshes = [bpy.data.objects[n] for n in new_names if bpy.data.objects[n].type == 'MESH']
    # placement: world = T * Ry(yaw) * Rx(rx) * scale, expressed in Blender space
    rot_g = Matrix.Rotation(math.radians(md.get('yaw', 0)), 3, 'Y') @ Matrix.Rotation(math.radians(md.get('rx', 0)), 3, 'X')
    rot_b = (C @ rot_g @ C.inverted()).to_4x4()
    place = Matrix.Translation(g2b(md['p'])) @ rot_b @ Matrix.Scale(md.get('scale', 1), 4)
    bpy.context.view_layer.update()
    for o in meshes:
        world = place @ o.matrix_world
        o.parent = None
        o.matrix_world = world
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = 'prop_%02d_%s' % (mi, md['id'])
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for n in new_names:  # empties left over from the import (joined meshes are already gone)
        o = bpy.data.objects.get(n)
        if o is not None and o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    biggest = max(obj.dimensions)
    target = TARGET_TRIS if biggest > 0.6 else TARGET_TRIS * 0.5 if biggest > 0.3 else TARGET_TRIS * 0.25
    if tris > target:
        mod = obj.modifiers.new('decimate', 'DECIMATE')
        mod.ratio = target / tris
        bpy.ops.object.modifier_apply(modifier=mod.name)
    after = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    # each instance gets its own materials so names are unique in the export
    for s in obj.material_slots:
        src = s.material
        key = '%s__%d' % (src.name.split('.')[0], mi)
        mat = src.copy()
        mat.name = key
        s.material = mat
        entry = {'model': md['id'], 'blend': 'glass' in src.name.lower(),
                 'emissive': md.get('emissive', 0)}
        if mat.node_tree:
            for n in mat.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image:
                    kind = classify(os.path.basename(n.image.filepath) or n.image.name)
                    if kind:
                        entry[kind] = os.path.basename(n.image.filepath.replace('\\', '/'))
        manifest[key] = entry
    obj['cast_shadow'] = 1 if md.get('shadow') else 0
    if md.get('emissive', 0) > 0:
        obj.visible_shadow = False  # the lamp must not shadow its own bulb
    prop_objects.append(obj)
    log('model %-28s %6d -> %6d tris' % (md['id'], tris, after))

# ---------------------------------------------------------------- lights
world = bpy.data.worlds.new('sky')
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
scene.world = world
world.light_settings.distance = 1.2  # ambient occlusion reach, metres
bg.inputs['Color'].default_value = (0, 0, 0, 1)
for l in room['lights']:
    col = hex_lin(l['color'])
    if l['type'] == 'sky':
        # The sky is an area light filling the window opening. Lighting the room from the
        # world background through a small window is far too noisy to bake.
        u, v = Vector(l['u']), Vector(l['v'])
        data = bpy.data.lights.new('sky portal', 'AREA')
        data.shape = 'RECTANGLE'
        data.size = u.length * 2
        data.size_y = v.length * 2
        area = data.size * data.size_y
        data.color = col
        data.energy = l['radiance'] * 4 * math.pi * area  # Blender: radiance = power / (4 pi area)
        o = bpy.data.objects.new('sky portal', data)
        o.location = g2b(l['c'])
        o.rotation_euler = g2b(l['nrm']).normalized().to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(o)
    elif l['type'] == 'sun':
        data = bpy.data.lights.new('sun', 'SUN')
        data.energy = l['irradiance']
        data.color = col
        data.angle = math.radians(max(1.0, l.get('spreadDeg', 1) * 2))
        o = bpy.data.objects.new('sun', data)
        o.rotation_euler = g2b(l['dir']).normalized().to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(o)
    else:
        spot = 'dir' in l
        data = bpy.data.lights.new(l.get('n', 'point'), 'SPOT' if spot else 'POINT')
        # Blender: radiant intensity = power / (4 pi^2); the game uses candela-like units
        data.energy = l['intensity'] * 4 * math.pi ** 2
        data.color = col
        data.shadow_soft_size = max(0.01, l.get('radius', 0.02))
        o = bpy.data.objects.new(data.name, data)
        o.location = g2b(l['p'])
        if spot:
            data.spot_size = math.radians(min(175, l.get('coneDeg', 60) * 2))
            data.spot_blend = 0.6
            o.rotation_euler = g2b(l['dir']).normalized().to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(o)

# ---------------------------------------------------------------- lightmap UVs
bpy.context.view_layer.update()


def make_active(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


make_active(arch)
arch.data.uv_layers.new(name='lm')
arch.data.uv_layers.active = arch.data.uv_layers['lm']
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0015, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
log('architecture unwrapped')

props = None
if prop_objects:
    bpy.ops.object.select_all(action='DESELECT')
    for o in prop_objects:
        if not o.data.uv_layers:
            o.data.uv_layers.new(name='UVMap')
        o.data.uv_layers[0].name = 'UVMap'
        o.select_set(True)
    bpy.context.view_layer.objects.active = prop_objects[0]
    shadow_flags = {o.name: o.get('cast_shadow', 0) for o in prop_objects}
    if len(prop_objects) > 1:
        bpy.ops.object.join()
    props = bpy.context.view_layer.objects.active
    props.name = 'props'
    props.data.name = 'props'
    # second UV set: the models' own unwraps, rescaled to equal texel density and packed into one atlas
    lm = props.data.uv_layers.new(name='lm')
    props.data.uv_layers.active = lm
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.002)
    bpy.ops.object.mode_set(mode='OBJECT')
    log('furniture joined and packed: %d faces' % len(props.data.polygons))

# ---------------------------------------------------------------- baking
B = room['bake']
EMAX = B['emax']


def bake_group(obj, size, name, grime, cache=None):
    """Bake one lightmap. `cache` carries ambient occlusion and grime between the unpowered and powered passes."""
    cache = cache if cache is not None else {}
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
    for slot_ in obj.material_slots:
        nt = slot_.material.node_tree
        node = nt.nodes.new('ShaderNodeTexImage')
        node.name = 'BAKE_TARGET'
        node.image = img
        for n in nt.nodes:
            n.select = False
        node.select = True
        nt.nodes.active = node
    make_active(obj)
    obj.data.uv_layers.active = obj.data.uv_layers['lm']
    scene.render.bake.margin = 8
    scene.render.bake.use_clear = True

    def run(kind, **kw):
        bpy.ops.object.bake(type=kind, uv_layer='lm', margin=8, use_clear=True, **kw)
        px = np.empty(size * size * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        return px.reshape(size, size, 4)[:, :, :3].copy()

    # Direct and bounced light are baked separately so the bounce can be lifted a little
    # (an artistic fill: a physically exact bake of this room is too dark to play in).
    scene.cycles.samples, keep = (12 if FAST else 48), scene.cycles.samples
    direct = run('DIFFUSE', pass_filter={'DIRECT'})
    scene.cycles.samples = keep
    log('%s: direct light baked' % name)
    indirect = run('DIFFUSE', pass_filter={'INDIRECT'})
    log('%s: bounced light baked' % name)

    def despeckle(buf):
        # a texel far brighter than the median of its 3x3 neighbourhood is replaced by its neighbours' mean
        lum = buf.mean(axis=2)
        pad = np.pad(lum, 1, mode='edge')
        stack = np.stack([pad[1 + dy:1 + dy + size, 1 + dx:1 + dx + size] for dy in (-1, 0, 1) for dx in (-1, 0, 1)])
        med = np.median(stack, axis=0)
        hot = lum > med * 2.0 + 0.01
        if hot.any():
            padc = np.pad(buf, ((1, 1), (1, 1), (0, 0)), mode='edge')
            neigh = (padc[:-2, 1:-1] + padc[2:, 1:-1] + padc[1:-1, :-2] + padc[1:-1, 2:]) / 4.0
            scale = (med / np.maximum(neigh.mean(axis=2), 1e-6))[..., None]
            buf[hot] = (neigh * np.minimum(scale, 1.0))[hot]
        return buf

    def soften(buf):
        # light 3x3 blur; bounced light has no sharp features worth keeping
        padc = np.pad(buf, ((1, 1), (1, 1), (0, 0)), mode='edge')
        return (padc[1:-1, 1:-1] * 4 + padc[:-2, 1:-1] * 2 + padc[2:, 1:-1] * 2 + padc[1:-1, :-2] * 2 + padc[1:-1, 2:] * 2
                + padc[:-2, :-2] + padc[:-2, 2:] + padc[2:, :-2] + padc[2:, 2:]) / 16.0

    indirect = soften(despeckle(despeckle(indirect)))
    light = despeckle(direct) + indirect * B.get('bounceBoost', 1.0)
    if 'ao' in cache:
        ao = cache['ao']
    else:
        scene.cycles.samples, keep = (16 if FAST else 48), scene.cycles.samples
        ao = run('AO')[:, :, :1]
        scene.cycles.samples = keep
        log('%s: ambient occlusion baked' % name)
        cache['ao'] = ao

    dirt = cache.get('dirt', np.ones((size, size, 1), dtype=np.float32))
    if grime and 'dirt' not in cache:
        # Temporarily route a world-space procedural dirt pattern into emission and bake that.
        restore = []
        for slot_ in obj.material_slots:
            mat = slot_.material
            if not mat.get('grimy'):
                continue
            nt = mat.node_tree
            out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
            old = out.inputs['Surface'].links[0].from_socket
            geo = nt.nodes.new('ShaderNodeNewGeometry')
            mapping = nt.nodes.new('ShaderNodeMapping')
            mapping.inputs['Scale'].default_value = (2.2, 2.2, 0.22)  # stretched vertically: runs and streaks
            streak = nt.nodes.new('ShaderNodeTexNoise')
            streak.inputs['Scale'].default_value = 3.0
            streak.inputs['Detail'].default_value = 3.0
            streak.inputs['Roughness'].default_value = 0.5
            blotch = nt.nodes.new('ShaderNodeTexNoise')
            blotch.inputs['Scale'].default_value = 0.9
            blotch.inputs['Detail'].default_value = 5.0
            ramp_s = nt.nodes.new('ShaderNodeValToRGB')
            ramp_s.color_ramp.elements[0].position = 0.48
            ramp_s.color_ramp.elements[1].position = 0.72
            ramp_b = nt.nodes.new('ShaderNodeValToRGB')
            ramp_b.color_ramp.elements[0].position = 0.42
            ramp_b.color_ramp.elements[1].position = 0.66
            sep = nt.nodes.new('ShaderNodeSeparateXYZ')
            low = nt.nodes.new('ShaderNodeMapRange')  # heavier grime near the floor
            low.inputs['From Min'].default_value = 0.0
            low.inputs['From Max'].default_value = 0.5
            low.inputs['To Min'].default_value = 1.0
            low.inputs['To Max'].default_value = 0.0
            mul1 = nt.nodes.new('ShaderNodeMath'); mul1.operation = 'MULTIPLY'
            add1 = nt.nodes.new('ShaderNodeMath'); add1.operation = 'ADD'; add1.use_clamp = True
            mul2 = nt.nodes.new('ShaderNodeMath'); mul2.operation = 'MULTIPLY'; mul2.inputs[1].default_value = 0.5
            inv = nt.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0
            emit = nt.nodes.new('ShaderNodeEmission')
            L = nt.links
            L.new(geo.outputs['Position'], mapping.inputs['Vector'])
            L.new(mapping.outputs['Vector'], streak.inputs['Vector'])
            L.new(geo.outputs['Position'], blotch.inputs['Vector'])
            L.new(streak.outputs[0], ramp_s.inputs['Fac'])
            L.new(blotch.outputs[0], ramp_b.inputs['Fac'])
            L.new(geo.outputs['Position'], sep.inputs['Vector'])
            L.new(sep.outputs['Z'], low.inputs['Value'])
            L.new(ramp_s.outputs['Color'], mul1.inputs[0])
            L.new(ramp_b.outputs['Color'], mul1.inputs[1])
            lowmul = nt.nodes.new('ShaderNodeMath'); lowmul.operation = 'MULTIPLY'
            L.new(low.outputs[0], lowmul.inputs[0])
            L.new(ramp_b.outputs['Color'], lowmul.inputs[1])
            L.new(mul1.outputs[0], add1.inputs[0])
            L.new(lowmul.outputs[0], add1.inputs[1])
            L.new(add1.outputs[0], mul2.inputs[0])
            L.new(mul2.outputs[0], inv.inputs[1])
            L.new(inv.outputs[0], emit.inputs['Color'])
            L.new(emit.outputs[0], out.inputs['Surface'])
            restore.append((nt, out, old))
        # non-grimy materials must bake as clean white
        white = []
        for slot_ in obj.material_slots:
            mat = slot_.material
            if mat.get('grimy'):
                continue
            nt = mat.node_tree
            out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
            if not out.inputs['Surface'].links:
                continue
            old = out.inputs['Surface'].links[0].from_socket
            emit = nt.nodes.new('ShaderNodeEmission')
            emit.inputs['Color'].default_value = (1, 1, 1, 1)
            nt.links.new(emit.outputs[0], out.inputs['Surface'])
            white.append((nt, out, old))
        scene.cycles.samples, keep = 4, scene.cycles.samples
        dirt = run('EMIT')[:, :, :1]
        scene.cycles.samples = keep
        for nt, out, old in restore + white:
            nt.links.new(old, out.inputs['Surface'])
        log('%s: grime baked' % name)
        cache['dirt'] = dirt

    amb = B.get('ambient')
    # Cycles diffuse lighting without colour is outgoing radiance for a white surface: irradiance / pi.
    irradiance = light * math.pi
    if amb:
        irradiance = irradiance + np.array(hex_lin(amb['color']), dtype=np.float32) * amb['irradiance'] * ao
    irradiance = irradiance * np.clip(dirt, 0.0, 1.0) * (0.7 + 0.3 * ao)  # grime, and extra contact darkening
    v = np.clip(irradiance / EMAX, 0.0, 1.0)
    enc = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(v, 1 / 2.4) - 0.055)
    enc = np.clip(enc + (np.random.rand(size, size, 3).astype(np.float32) - 0.5) / 255.0, 0.0, 1.0)
    out_img = bpy.data.images.new(name + '_out', size, size, alpha=False)
    out_img.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = enc
    out_img.pixels.foreach_set(rgba.ravel())
    out_img.filepath_raw = os.path.join(OUT, name + '.png')
    out_img.file_format = 'PNG'
    out_img.save()
    log('%s: wrote %s.png (peak irradiance %.1f)' % (name, name, float(irradiance.max())))


arch_cache, props_cache = {}, {}
bake_group(arch, 1024 if FAST else 2048, LEVEL + '_arch', True, arch_cache)
if props:
    bake_group(props, 512 if FAST else 1024, LEVEL + '_props', False, props_cache)

# Powered pass: every ceiling fitting becomes a light, baked into a second pair of lightmaps that the
# game swaps in when the mains power comes on. Same UVs, so one exported model serves both.
tubes = [m for m in room.get('models', []) if m['id'] == 'mounted_fluorescent_lights']
if tubes and room.get('poweredLights', True):
    tube_power = float(room.get('tubeWatts', 22))
    for k, m in enumerate(tubes):
        data = bpy.data.lights.new('tube %d' % k, 'AREA')
        data.shape = 'RECTANGLE'
        data.size = 0.95
        data.size_y = 0.32
        data.energy = tube_power
        data.color = hex_lin('#e4ecff')
        o = bpy.data.objects.new('tube %d' % k, data)
        o.location = g2b([m['p'][0], m['p'][1] - 0.06, m['p'][2]])
        o.rotation_euler = (0, 0, math.radians(m.get('yaw', 0)))  # area lights face -Z in Blender: straight down
        scene.collection.objects.link(o)
    log('powered pass: %d tube lights at %.0f W' % (len(tubes), tube_power))
    bake_group(arch, 1024 if FAST else 2048, LEVEL + '_arch_power', True, arch_cache)
    if props:
        bake_group(props, 512 if FAST else 1024, LEVEL + '_props_power', False, props_cache)

# ---------------------------------------------------------------- export
bpy.ops.object.select_all(action='DESELECT')
arch.select_set(True)
if props:
    props.select_set(True)
bpy.context.view_layer.objects.active = arch
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, LEVEL + '.glb'),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_texcoords=True,
    export_normals=True,
    export_tangents=False,
    export_materials='EXPORT',
    export_image_format='NONE',
    export_animations=False,
    export_cameras=False,
    export_lights=False,
)
tri_arch = sum(len(p.vertices) - 2 for p in arch.data.polygons)
tri_props = sum(len(p.vertices) - 2 for p in props.data.polygons) if props else 0
json.dump({'id': LEVEL, 'emax': EMAX, 'materials': manifest, 'triangles': {'arch': tri_arch, 'props': tri_props}, 'fast': FAST},
          open(os.path.join(OUT, LEVEL + '.json'), 'w', encoding='utf-8'), indent=1)
log('exported %s.glb: %d architecture + %d furniture triangles' % (LEVEL, tri_arch, tri_props))
if JUNCTION and os.path.lexists(JUNCTION):
    os.rmdir(JUNCTION)
