"""Mara's right hand gripping the torch, and the sleeve of her coat.

Run (from the project root):
  blender -b -P tools/blender/make_hand.py

Needs the MPFB add-on (MakeHuman for Blender), like make_listener.py.

1. A MakeHuman body with the game-engine skeleton (only the right hand and
   forearm are kept).
2. The grip is solved, not posed by hand: a cylinder the size of the torch's
   grip is placed across the palm, and each finger joint (then the thumb)
   closes a few degrees at a time until that segment of the finger touches it.
3. The pose is frozen, everything but the hand and 17 cm of forearm is cut
   away, and the wrist is bent so the forearm runs back toward the body.
4. A coat sleeve (a tube with a turned cuff and creases) is built around the
   forearm. Skin and fabric are procedural nodes, baked to textures.
5. Exported in the torch's grip frame: the grip axis is -Z (forward), the
   palm faces -X, its centre is the origin. The game parents it to the torch.

Output: public/assets/models/hand/hand.glb, hand_albedo.jpg, hand_normal.jpg,
hand_rough.jpg, sleeve_albedo.jpg, sleeve_normal.jpg
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'assets', 'models', 'hand')
os.makedirs(OUT, exist_ok=True)
GRIP_R = 0.0205  # radius of the torch's grip (src/gameplay/Flashlight.ts)
KEEP_FOREARM = 0.12  # metres of forearm behind the wrist
WRIST_BEND = math.radians(30)  # all of it inside the cuff: a visible bend reads as a broken wrist
SKIN_RES = 2048
FABRIC_RES = 512


def log(msg):
    print('[hand] ' + msg, flush=True)


def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


bpy.ops.wm.read_factory_settings(use_empty=True)
MODULE = 'bl_ext.user_default.mpfb'
if MODULE not in bpy.context.preferences.addons:
    bpy.ops.preferences.addon_enable(module=MODULE)
from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.user_default.mpfb.services.targetservice import TargetService  # noqa: E402

base = HumanService.create_human(mask_helpers=True, detailed_helpers=False, extra_vertex_groups=True, feet_on_ground=False, scale=0.1)
bpy.context.view_layer.objects.active = base
TargetService.bake_targets(base)
rig = HumanService.add_builtin_rig(base, 'game_engine', import_weights=True)
if rig is None:
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')


def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


# ---------------------------------------------------------------- strip helper geometry
activate(base)
for m in list(base.modifiers):
    if m.type == 'MASK':
        base.modifiers.remove(m)
body_group = base.vertex_groups.get('body')
if body_group is not None:
    gi = body_group.index
    bm = bmesh.new()
    bm.from_mesh(base.data)
    layer = bm.verts.layers.deform.verify()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if gi not in v[layer]], context='VERTS')
    bm.to_mesh(base.data)
    bm.free()

# ---------------------------------------------------------------- the grip, measured from the skeleton
mw = rig.matrix_world


def head(name):
    return mw @ rig.data.bones[name].head_local


def tail(name):
    return mw @ rig.data.bones[name].tail_local


W, M, I, P, T = head('hand_r'), head('middle_01_r'), head('index_01_r'), head('pinky_01_r'), head('thumb_01_r')
L = (M - W).length
f = (M - W).normalized()  # wrist to knuckles
a = (I - P)
a = (a - f * a.dot(f)).normalized()  # across the knuckles, pinky to index
n = f.cross(a).normalized()
# n must point out of the palm: the thumb's base and the resting curl of the fingers lie that way
vote = (T - W).dot(n) + (tail('middle_03_r') - M).dot(n) * 2
if vote < 0:
    n = -n
log('hand length %.3f m; palm vote %.4f' % (L, vote))

# vertex sets by the bone that moves them most
groups = {g.index: g.name for g in base.vertex_groups}
bone_names = {b.name for b in rig.data.bones}
owner = {}
for v in base.data.vertices:
    best = max((g for g in v.groups if groups[g.group] in bone_names), key=lambda g: g.weight, default=None)
    if best is not None and best.weight > 0.35:
        owner.setdefault(groups[best.group], []).append(v.index)

# the palm surface along n, around the middle of the palm
palm_ids = owner.get('hand_r', [])
palm_depth = max(((base.matrix_world @ base.data.vertices[i].co) - W).dot(n) for i in palm_ids
                 if abs(((base.matrix_world @ base.data.vertices[i].co) - W).dot(a)) < 0.02)
# How a torch is really held: the handle lies diagonally across the palm, from the base of the index
# finger to the heel of the hand, so the forearm runs back nearly in line with the beam.
axis = (a + f * 0.7).normalized()
C = W + f * (0.8 * L) + n * (palm_depth + GRIP_R - 0.001)
log('palm depth %.4f; grip centre %s' % (palm_depth, tuple(round(c, 3) for c in C)))


def axis_dist(p):
    d = p - C
    return (d - axis * d.dot(axis)).length


# ---------------------------------------------------------------- close the hand around it
activate(rig)
bpy.ops.object.mode_set(mode='POSE')
pb = rig.pose.bones
dg = bpy.context.evaluated_depsgraph_get()


def coords(ids):
    dg.update()
    ev = base.evaluated_get(dg)
    me = ev.to_mesh()
    pts = [ev.matrix_world @ me.vertices[i].co for i in ids]
    ev.to_mesh_clear()
    return pts


def closest(ids):
    return min((axis_dist(p) for p in coords(ids)), default=1.0)


def distal(bone, ids):
    """The outer half of a finger segment: what meets the handle as the finger wraps."""
    b = pb[bone]
    h, t = mw @ b.head, mw @ b.tail
    d = (t - h)
    span = d.length
    d = d.normalized()
    pts = coords(ids)
    out = [i for i, p_ in zip(ids, pts) if (p_ - h).dot(d) > 0.45 * span]
    return out if len(out) >= 4 else ids


def curl_axis(bone, ids):
    """The local axis (and sign) that brings this segment toward the grip."""
    b = pb[bone]
    b.rotation_mode = 'XYZ'
    best, choice = None, ('X', 1)
    for ax in ('X', 'Z'):
        for sign in (1, -1):
            setattr(b.rotation_euler, ax.lower(), math.radians(25) * sign)
            d = closest(ids)
            setattr(b.rotation_euler, ax.lower(), 0.0)
            if best is None or d < best:
                best, choice = d, (ax, sign)
    bpy.context.view_layer.update()
    return choice


def close(bone, limit_deg=100, step_deg=2.5, gap=0.0005):
    ids = owner.get(bone, [])
    if bone not in pb or not ids:
        return 0.0
    ids = distal(bone, ids)
    ax, sign = curl_axis(bone, ids)
    b = pb[bone]
    angle = 0.0
    if closest(ids) < GRIP_R + gap:
        return 0.0
    while angle < limit_deg:
        angle += step_deg
        setattr(b.rotation_euler, ax.lower(), math.radians(angle) * sign)
        if closest(ids) < GRIP_R + gap:
            angle -= step_deg
            setattr(b.rotation_euler, ax.lower(), math.radians(angle) * sign)
            break
    bpy.context.view_layer.update()
    return angle


SQUISH = 0.003  # finger pads give a little against the handle


def wrap(finger):
    """Close the three joints of a finger together, a few degrees a pass, each until it meets the handle."""
    bones = ['%s_%02d_r' % (finger, k) for k in (1, 2, 3)]
    limits = [90, 105, 75]
    state = []
    for bone in bones:
        ids = owner.get(bone, [])
        if bone not in pb or not ids:
            state.append(None)
            continue
        ids = distal(bone, ids)
        ax, sign = curl_axis(bone, ids)
        state.append({'bone': pb[bone], 'ids': ids, 'ax': ax.lower(), 'sign': sign, 'angle': 0.0, 'done': False})
    for _ in range(40):
        moved = False
        for st, lim in zip(state, limits):
            if st is None or st['done']:
                continue
            st['angle'] += 4.0
            setattr(st['bone'].rotation_euler, st['ax'], math.radians(st['angle']) * st['sign'])
            if st['angle'] > lim or closest(st['ids']) < GRIP_R - SQUISH:
                st['angle'] -= 4.0
                setattr(st['bone'].rotation_euler, st['ax'], math.radians(st['angle']) * st['sign'])
                st['done'] = True
            else:
                moved = True
        if not moved:
            break
    bpy.context.view_layer.update()
    return [st['angle'] if st else 0.0 for st in state]


for finger in ('index', 'middle', 'ring', 'pinky'):
    log('%-6s closed %s' % (finger, ['%.0f' % g for g in wrap(finger)]))

# The thumb comes over the top of the handle: search its first two joints for the pose that lays
# the tip on the far side of the grip, above the index finger, without passing through it.
target = C + n * (GRIP_R * 0.75) - f * (GRIP_R * 0.9) + axis * 0.012
t1, t2, t3 = pb['thumb_01_r'], pb['thumb_02_r'], pb['thumb_03_r']
for b in (t1, t2, t3):
    b.rotation_mode = 'XYZ'
thumb_ids = owner.get('thumb_02_r', []) + owner.get('thumb_03_r', [])
best = None
for rx in range(-80, 81, 10):
    for rz in range(-80, 81, 10):
        t1.rotation_euler = (math.radians(rx), 0, math.radians(rz))
        for bend in (0, 20, 40):
            t2.rotation_euler = (math.radians(bend), 0, 0)
            t3.rotation_euler = (math.radians(bend * 0.8), 0, 0)
            bpy.context.view_layer.update()
            d = (mw @ t3.tail - target).length
            if best is None or d < best[0]:
                best = (d, rx, rz, bend)
cands = []
for rx in range(best[1] - 10, best[1] + 11, 5):
    for rz in range(best[2] - 10, best[2] + 11, 5):
        for bend in (best[3] - 10, best[3], best[3] + 10):
            t1.rotation_euler = (math.radians(rx), 0, math.radians(rz))
            t2.rotation_euler = (math.radians(bend), 0, 0)
            t3.rotation_euler = (math.radians(bend * 0.8), 0, 0)
            bpy.context.view_layer.update()
            cands.append(((mw @ t3.tail - target).length, rx, rz, bend))
cands.sort()
chosen = cands[0]
for d, rx, rz, bend in cands[:12]:  # the closest pose that does not sink into the handle
    t1.rotation_euler = (math.radians(rx), 0, math.radians(rz))
    t2.rotation_euler = (math.radians(bend), 0, 0)
    t3.rotation_euler = (math.radians(bend * 0.8), 0, 0)
    if not thumb_ids or closest(thumb_ids) > GRIP_R - SQUISH:
        chosen = (d, rx, rz, bend)
        break
d, rx, rz, bend = chosen
t1.rotation_euler = (math.radians(rx), 0, math.radians(rz))
t2.rotation_euler = (math.radians(bend), 0, 0)
t3.rotation_euler = (math.radians(bend * 0.8), 0, 0)
bpy.context.view_layer.update()
log('thumb  rx %d rz %d bend %d, tip %.1f mm from target' % (rx, rz, bend, d * 1000))
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- freeze, cut away the rest
activate(base)
for m in list(base.modifiers):
    if m.type == 'ARMATURE':
        bpy.ops.object.modifier_apply(modifier=m.name)
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
u = (W - head('lowerarm_r')).normalized()  # elbow to wrist
hand_bones = {name for name in groups.values() if name.endswith('_r') and (name.startswith(('hand', 'thumb', 'index', 'middle', 'ring', 'pinky')))}
keep_bones = hand_bones | {'lowerarm_r', 'lowerarm_twist_01_r'}
bm = bmesh.new()
bm.from_mesh(base.data)
layer = bm.verts.layers.deform.verify()
name_of = {i: nm for i, nm in groups.items()}
drop = []
for v in bm.verts:
    w = v[layer]
    arm = sum(wt for gi_, wt in w.items() if name_of.get(gi_) in keep_bones)
    behind = (v.co - W).dot(-u)
    if arm < 0.5 or behind > KEEP_FOREARM:
        drop.append(v)
bmesh.ops.delete(bm, geom=drop, context='VERTS')
# a ragged cut would show; tidy the open end into a clean ring
bm.to_mesh(base.data)
bm.free()
bpy.data.objects.remove(rig)
nails = base.vertex_groups.get('fingernails')
attr = base.data.color_attributes.new('nails', 'FLOAT_COLOR', 'POINT')
for v in base.data.vertices:
    w = 0.0
    if nails is not None:
        for g in v.groups:
            if g.group == nails.index:
                w = g.weight
    attr.data[v.index].color = (w, w, w, 1.0)
base.vertex_groups.clear()
log('hand mesh: %d verts, %d faces' % (len(base.data.vertices), len(base.data.polygons)))

# ---------------------------------------------------------------- bend the wrist: the forearm angles back toward the body
# Rotating -u (wrist to elbow) toward -axis (backward along the torch) is a turn about k.
k = (-u).cross(-axis).normalized()
for v in base.data.vertices:
    behind = (v.co - W).dot(-u)
    w = smooth(0.01, 0.07, behind)  # starts under the cuff and spreads up the forearm
    if w > 0:
        v.co = W + Matrix.Rotation(WRIST_BEND * w, 3, k) @ (v.co - W)
forearm = (Matrix.Rotation(WRIST_BEND, 3, k) @ -u).normalized()  # wrist to elbow, after the bend
for p in base.data.polygons:
    p.use_smooth = True

# ---------------------------------------------------------------- the sleeve
pts = [v.co for v in base.data.vertices if 0.03 < (v.co - W).dot(forearm) < KEEP_FOREARM]
side1 = forearm.cross(n).normalized()
side2 = forearm.cross(side1).normalized()


def radius_at(t):
    ring = [p for p in pts if abs((p - W).dot(forearm) - t) < 0.012]
    if not ring:
        return 0.04
    centre = sum(ring, Vector()) / len(ring)
    return max(((p - centre) - forearm * (p - centre).dot(forearm)).length for p in ring), centre


bm = bmesh.new()
uv_layer = bm.loops.layers.uv.new('UVMap')
SEG, RINGS = 28, 14
t0, t1 = 0.004, KEEP_FOREARM + 0.02  # the cuff comes down over the wrist, as a winter coat's does
rings = []
import random  # noqa: E402

random.seed(7)
folds = [(random.uniform(0, 2 * math.pi), random.uniform(0.004, 0.009), random.uniform(2, 4)) for _ in range(5)]
last_centre = W + forearm * t0
for r_i in range(RINGS + 1):
    t = t0 + (t1 - t0) * r_i / RINGS
    got = radius_at(min(t, KEEP_FOREARM - 0.01))
    rad, centre = (got if isinstance(got, tuple) else (got, last_centre))
    last_centre = centre
    cuff = 0.005 * math.exp(-((t - t0) / 0.014) ** 2)  # the turned-back cuff stands proud, loose at the wrist
    ring = []
    for s in range(SEG):
        ang = 2 * math.pi * s / SEG
        crease = sum(amp * math.sin(ang * freq + ph + t * 40) for ph, amp, freq in folds) * smooth(t0 + 0.01, t0 + 0.05, t)
        r = rad + 0.005 + cuff + crease * 0.35
        ring.append(bm.verts.new(centre + (side1 * math.cos(ang) + side2 * math.sin(ang)) * r))
    rings.append(ring)
for r_i in range(RINGS):
    for s in range(SEG):
        a0, a1 = rings[r_i][s], rings[r_i][(s + 1) % SEG]
        b0, b1 = rings[r_i + 1][s], rings[r_i + 1][(s + 1) % SEG]
        face = bm.faces.new((a0, b0, b1, a1))
        for loop, (uu, vv) in zip(face.loops, ((s, r_i), (s, r_i + 1), (s + 1, r_i + 1), (s + 1, r_i))):
            loop[uv_layer].uv = (uu / SEG * 2, vv / RINGS * 3)
bm.normal_update()
# make sure the outside faces out
centre_line = W + forearm * (t0 + t1) / 2
outward = sum(((f_.calc_center_median() - centre_line) - forearm * (f_.calc_center_median() - centre_line).dot(forearm)).normalized().dot(f_.normal) for f_ in bm.faces)
if outward < 0:
    for f_ in bm.faces:
        f_.normal_flip()
sleeve_me = bpy.data.meshes.new('sleeve')
bm.to_mesh(sleeve_me)
bm.free()
sleeve = bpy.data.objects.new('sleeve', sleeve_me)
bpy.context.scene.collection.objects.link(sleeve)
for p in sleeve_me.polygons:
    p.use_smooth = True
log('sleeve: %d faces' % len(sleeve_me.polygons))

# ---------------------------------------------------------------- materials, baked
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX'
    scene.cycles.device = 'GPU'
except Exception:  # noqa: BLE001
    pass
scene.cycles.samples = 32


def node_kit(mat):
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next(nd for nd in nodes if nd.type == 'BSDF_PRINCIPLED')
    co = nodes.new('ShaderNodeTexCoord')

    def noise(scale, detail=5.0, rough=0.55, vec='Object'):
        nd = nodes.new('ShaderNodeTexNoise')
        nd.inputs['Scale'].default_value = scale
        nd.inputs['Detail'].default_value = detail
        nd.inputs['Roughness'].default_value = rough
        links.new(co.outputs[vec], nd.inputs['Vector'])
        return nd.outputs['Fac']

    def ramp(src, stops):
        r = nodes.new('ShaderNodeValToRGB')
        els = r.color_ramp.elements
        while len(els) < len(stops):
            els.new(0.5)
        for el, (pos, col) in zip(els, stops):
            el.position = pos
            el.color = col
        links.new(src, r.inputs['Fac'])
        return r.outputs['Color']

    def mix(x, y, fac, blend='MIX'):
        m = nodes.new('ShaderNodeMix')
        m.data_type = 'RGBA'
        m.blend_type = blend
        if isinstance(fac, float):
            m.inputs[0].default_value = fac
        else:
            links.new(fac, m.inputs[0])
        links.new(x, m.inputs[6])
        links.new(y, m.inputs[7])
        return m.outputs[2]

    def bump(height, strength, dist, normal=None):
        b = nodes.new('ShaderNodeBump')
        b.inputs['Strength'].default_value = strength
        b.inputs['Distance'].default_value = dist
        links.new(height, b.inputs['Height'])
        if normal is not None:
            links.new(normal, b.inputs['Normal'])
        return b.outputs['Normal']

    return nodes, links, bsdf, co, noise, ramp, mix, bump


def bake(obj, mat, res, passes):
    nodes = mat.node_tree.nodes
    img_node = nodes.new('ShaderNodeTexImage')
    for nd in nodes:
        nd.select = False
    img_node.select = True
    nodes.active = img_node
    activate(obj)
    for kind, name in passes:
        img = bpy.data.images.new(name, res, res, alpha=False)
        if kind != 'DIFFUSE':
            img.colorspace_settings.name = 'Non-Color'
        img_node.image = img
        extra = {'pass_filter': {'COLOR'}} if kind == 'DIFFUSE' else {}
        bpy.ops.object.bake(type=kind, margin=8, use_clear=True, **extra)
        img.filepath_raw = os.path.join(OUT, name + '.jpg')
        img.file_format = 'JPEG'
        img.save()
        log('baked %s' % name)
    nodes.remove(img_node)


# skin: winter-cold hands, red at the knuckles and fingertips, dry, grime in the creases
skin = bpy.data.materials.new('mara_skin')
skin.use_nodes = True
nodes, links, bsdf, co, noise, ramp, mix, bump = node_kit(skin)
base_col = ramp(noise(40.0), [(0.3, (0.42, 0.27, 0.21, 1)), (0.7, (0.5, 0.33, 0.26, 1))])
geo = nodes.new('ShaderNodeNewGeometry')
red = ramp(geo.outputs['Pointiness'], [(0.5, (0, 0, 0, 1)), (0.56, (1, 1, 1, 1))])
col = mix(base_col, ramp(noise(20.0), [(0.3, (0.5, 0.2, 0.17, 1)), (0.7, (0.56, 0.24, 0.2, 1))]), mix(red, ramp(noise(6.0), [(0.4, (0, 0, 0, 1)), (0.7, (0.5, 0.5, 0.5, 1))]), 0.5, 'ADD'))
ao = nodes.new('ShaderNodeAmbientOcclusion')
ao.inputs['Distance'].default_value = 0.012
col = mix(col, ramp(ao.outputs['AO'], [(0.3, (0.25, 0.2, 0.17, 1)), (0.95, (1, 1, 1, 1))]), 1.0, 'MULTIPLY')
nail_mask = nodes.new('ShaderNodeVertexColor')
nail_mask.layer_name = 'nails'
col = mix(col, ramp(noise(60.0), [(0.3, (0.55, 0.42, 0.38, 1)), (0.7, (0.62, 0.5, 0.45, 1))]), nail_mask.outputs['Color'])
links.new(col, bsdf.inputs['Base Color'])
links.new(mix(ramp(noise(25.0), [(0.3, (0.5, 0.5, 0.5, 1)), (0.7, (0.66, 0.66, 0.66, 1))]), ramp(noise(9.0), [(0.0, (0.3, 0.3, 0.3, 1)), (1.0, (0.3, 0.3, 0.3, 1))]), nail_mask.outputs['Color']), bsdf.inputs['Roughness'])
nrm = bump(noise(400.0, 3.0), 0.25, 0.0008)
nrm = bump(noise(90.0, 6.0, 0.7), 0.2, 0.0012, nrm)
links.new(nrm, bsdf.inputs['Normal'])
base.data.materials.clear()
base.data.materials.append(skin)
base.name = 'hand'
bake(base, skin, SKIN_RES, (('DIFFUSE', 'hand_albedo'), ('NORMAL', 'hand_normal'), ('ROUGHNESS', 'hand_rough')))

# sleeve: dark waxed cotton, worn pale at the cuff edge; a woven texture that tiles
cloth = bpy.data.materials.new('sleeve_cloth')
cloth.use_nodes = True
nodes, links, bsdf, co, noise, ramp, mix, bump = node_kit(cloth)
uvs = co.outputs['UV']


def weave(axis_name, freq):
    wv = nodes.new('ShaderNodeTexWave')
    wv.wave_type = 'BANDS'
    wv.bands_direction = axis_name
    wv.inputs['Scale'].default_value = freq
    wv.inputs['Distortion'].default_value = 0.0
    links.new(uvs, wv.inputs['Vector'])
    return wv.outputs['Fac']


mx = nodes.new('ShaderNodeMath')
mx.operation = 'MAXIMUM'
links.new(weave('X', 220.0), mx.inputs[0])
links.new(weave('Y', 220.0), mx.inputs[1])
cloth_col = ramp(noise(12.0, 6.0, 0.6, 'UV'), [(0.3, (0.035, 0.04, 0.032, 1)), (0.7, (0.06, 0.065, 0.05, 1))])
worn = ramp(noise(30.0, 4.0, 0.6, 'UV'), [(0.62, (0, 0, 0, 1)), (0.8, (1, 1, 1, 1))])
cloth_col = mix(cloth_col, (lambda: ramp(noise(5.0, 2.0, 0.5, 'UV'), [(0.0, (0.12, 0.11, 0.09, 1)), (1.0, (0.12, 0.11, 0.09, 1))]))(), worn)
links.new(cloth_col, bsdf.inputs['Base Color'])
links.new(ramp(worn, [(0.0, (0.55, 0.55, 0.55, 1)), (1.0, (0.85, 0.85, 0.85, 1))]), bsdf.inputs['Roughness'])
links.new(bump(mx.outputs[0], 0.35, 0.0006), bsdf.inputs['Normal'])
sleeve.data.materials.append(cloth)
bake(sleeve, cloth, FABRIC_RES, (('DIFFUSE', 'sleeve_albedo'), ('NORMAL', 'sleeve_normal')))
if 'nails' in base.data.color_attributes:
    base.data.color_attributes.remove(base.data.color_attributes['nails'])
for mat in (skin, cloth):  # plain materials in the export; the game applies the maps
    for nd in list(mat.node_tree.nodes):
        if nd.type not in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL'):
            mat.node_tree.nodes.remove(nd)

# ---------------------------------------------------------------- into the grip frame, export
# frame axes: X = out of the back of the hand (-n), Z = backward along the grip (-axis), Y = Z x X
X = -n
Z = -axis
X = (X - Z * X.dot(Z)).normalized()
Y = Z.cross(X).normalized()
R = Matrix((X, Y, Z))  # rows: world -> frame
to_blender = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))  # frame (x, y, z) -> Blender (x, -z, y), which glTF maps back
M3 = to_blender @ R
for obj in (base, sleeve):
    for v in obj.data.vertices:
        v.co = M3 @ (v.co - C)
    obj.data.update()
bpy.ops.object.select_all(action='DESELECT')
base.select_set(True)
sleeve.select_set(True)
bpy.context.view_layer.objects.active = base
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'hand.glb'),
    export_format='GLB',
    use_selection=True,
    export_yup=True,
    export_materials='EXPORT',
    export_image_format='NONE',
    export_skins=False,
    export_animations=False,
    export_morph=False,
)
log('wrote hand.glb (%d bytes)' % os.path.getsize(os.path.join(OUT, 'hand.glb')))
