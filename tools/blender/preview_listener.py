"""Render look-development previews of the Listener as the game will show it: in the dark,
lit by a torch from the camera.

Run (from the project root):
  blender -b -P tools/blender/preview_listener.py -- <output-dir>

Writes listener_body.png (full figure) and listener_face.png (head close-up).
"""
import math
import os
import sys

import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'public', 'assets', 'models', 'listener')
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(ROOT, 'tools', 'blender', 'out')
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, 'listener.glb'))
body = next(o for o in bpy.context.scene.objects if o.type == 'MESH')

mat = bpy.data.materials.new('preview_skin')
mat.use_nodes = True
nodes, links = mat.node_tree.nodes, mat.node_tree.links
bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')


def tex(name, colour):
    n = nodes.new('ShaderNodeTexImage')
    n.image = bpy.data.images.load(os.path.join(SRC, name))
    if not colour:
        n.image.colorspace_settings.name = 'Non-Color'
    return n


tint = float(os.environ.get('SKIN_TINT', '0.1'))  # matches the game's colour multiplier (linear)
alb = tex('listener_albedo.jpg', True)
mul = nodes.new('ShaderNodeMix')
mul.data_type = 'RGBA'
mul.blend_type = 'MULTIPLY'
mul.inputs[0].default_value = 1.0
links.new(alb.outputs['Color'], mul.inputs[6])
mul.inputs[7].default_value = (tint, tint, tint, 1)
links.new(mul.outputs[2], bsdf.inputs['Base Color'])
links.new(tex('listener_rough.jpg', False).outputs['Color'], bsdf.inputs['Roughness'])
nm = nodes.new('ShaderNodeNormalMap')
links.new(tex('listener_normal.jpg', False).outputs['Color'], nm.inputs['Color'])
links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
body.data.materials.clear()
body.data.materials.append(mat)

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
scene.cycles.samples = 64
scene.cycles.use_denoising = True
scene.render.resolution_x = 900
scene.render.resolution_y = 1100
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Punchy'
world = bpy.data.worlds.new('dark')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.004, 0.005, 0.007, 1)
scene.world = world
# a floor and a wall behind, so the torch has something to fall on
bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, 0))
bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 2.0, 3), rotation=(math.pi / 2, 0, 0))

cam_data = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
spot_data = bpy.data.lights.new('torch', 'SPOT')
spot_data.energy = float(os.environ.get('TORCH_W', '60'))
spot_data.spot_size = math.radians(55)
spot_data.spot_blend = 0.6
spot_data.shadow_soft_size = 0.02
spot = bpy.data.objects.new('torch', spot_data)
scene.collection.objects.link(spot)


def shot(name, eye, target, lens):
    cam.location = eye
    d = Vector(target) - Vector(eye)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    cam_data.lens = lens
    spot.location = Vector(eye) + Vector((0.15, 0.1, -0.12))
    spot.rotation_euler = (Vector(target) - spot.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)
    print('[preview] wrote %s' % scene.render.filepath, flush=True)


# MakeHuman faces -Y in Blender
shot('listener_body.png', (0.25, -2.6, 1.55), (0, 0, 1.25), 30)
shot('listener_face.png', (0.12, -0.75, 2.05), (0, 0, 2.08), 50)
