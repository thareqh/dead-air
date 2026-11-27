"""The Listener's skin: procedural nodes baked to three 2K maps on MakeHuman's UVs.

Grey, bloodless skin stretched over bone: blotchy mottling, a web of dark veins
in patches, grime packed into every crease, dirt rising from the feet, wet in
places where skin should be dry. Built from procedural nodes in object space
(the mesh is in metres, Z up, feet at 0), then baked so the game can use it on
phones:

  listener_albedo.jpg  base colour (sRGB)
  listener_normal.jpg  tangent-space normals, OpenGL convention (+Y up)
  listener_rough.jpg   roughness (linear)

Used by make_listener.py; not run on its own.
"""
import os

import bpy

RES = 2048


def _gpu(scene, log):
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA'):
            prefs.compute_device_type = kind
            prefs.get_devices()
            if any(d.type == kind for d in prefs.devices):
                for d in prefs.devices:
                    d.use = d.type == kind
                scene.cycles.device = 'GPU'
                log('baking on %s' % kind)
                return
    except Exception as exc:  # noqa: BLE001
        log('GPU unavailable, baking on CPU: %s' % exc)


def bake_skin(obj, mat, out_dir, log):
    if not obj.data.uv_layers:
        log('no UVs on the body; skin not baked')
        return False
    log('UV layers: %s' % [u.name for u in obj.data.uv_layers])
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    _gpu(scene, log)
    scene.cycles.samples = 48
    scene.cycles.use_denoising = False

    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    co = nodes.new('ShaderNodeTexCoord')

    def noise(scale, detail=6.0, rough=0.55, dist=0.0):
        n = nodes.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = rough
        n.inputs['Distortion'].default_value = dist
        links.new(co.outputs['Object'], n.inputs['Vector'])
        return n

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

    def mix(a, b, fac, blend='MIX'):
        m = nodes.new('ShaderNodeMix')
        m.data_type = 'RGBA'
        m.blend_type = blend
        if isinstance(fac, float):
            m.inputs[0].default_value = fac
        else:
            links.new(fac, m.inputs[0])
        links.new(a, m.inputs[6])
        links.new(b, m.inputs[7])
        return m.outputs[2]

    def rgb(r, g, b):
        n = nodes.new('ShaderNodeRGB')
        n.outputs[0].default_value = (r, g, b, 1)
        return n.outputs[0]

    def math(op, a, b):
        n = nodes.new('ShaderNodeMath')
        n.operation = op
        for i, v in enumerate((a, b)):
            if isinstance(v, float):
                n.inputs[i].default_value = v
            else:
                links.new(v, n.inputs[i])
        return n.outputs[0]

    sep = nodes.new('ShaderNodeSeparateXYZ')
    links.new(co.outputs['Object'], sep.inputs['Vector'])

    def band(src, lo, hi, a=0.0, b=1.0):
        m = nodes.new('ShaderNodeMapRange')
        m.clamp = True
        m.inputs['From Min'].default_value = lo
        m.inputs['From Max'].default_value = hi
        m.inputs['To Min'].default_value = a
        m.inputs['To Max'].default_value = b
        links.new(src, m.inputs['Value'])
        return m.outputs['Result']

    head = band(sep.outputs['Z'], 1.8, 2.0)  # 0 below the neck, 1 on the head

    # base: cold grey-brown with a sick green undertone; blotched with dull bruising
    mottle = ramp(noise(5.0, 8.0, 0.6, 0.4).outputs['Fac'], [(0.32, (0.20, 0.21, 0.19, 1)), (0.68, (0.36, 0.37, 0.33, 1))])
    bruise_col = ramp(noise(3.0).outputs['Fac'], [(0.3, (0.17, 0.11, 0.12, 1)), (0.7, (0.26, 0.17, 0.18, 1))])
    blotch = ramp(noise(1.6, 4.0, 0.5).outputs['Fac'], [(0.55, (0, 0, 0, 1)), (0.75, (0.8, 0.8, 0.8, 1))])
    col = mix(mottle, bruise_col, blotch)
    # the head is tighter and paler, stretched over the skull
    col = mix(col, mix(col, rgb(0.42, 0.42, 0.38), 0.45), head)
    # fine speckle, like old skin
    speck = ramp(noise(60.0, 2.0).outputs['Fac'], [(0.55, (1, 1, 1, 1)), (0.78, (0.72, 0.70, 0.68, 1))])
    col = mix(col, speck, 1.0, 'MULTIPLY')

    # veins: contour lines of warped noise (thin, winding, branching), in patches, most on head and neck
    def ridge(scale, width, dist):
        n = noise(scale, 3.0, 0.5, dist)
        d = math('ABSOLUTE', math('SUBTRACT', n.outputs['Fac'], 0.5), 0.0)
        return band(d, 0.0, width, 1.0, 0.0)

    lines = math('MAXIMUM', ridge(5.0, 0.018, 1.2), math('MULTIPLY', ridge(13.0, 0.012, 0.8), 0.7))
    vein_mask = math('MAXIMUM', ramp(noise(1.8).outputs['Fac'], [(0.52, (0, 0, 0, 1)), (0.66, (1, 1, 1, 1))]), math('MULTIPLY', head, 0.8))
    vein = math('MULTIPLY', lines, vein_mask)
    col = mix(col, rgb(0.10, 0.10, 0.15), math('MULTIPLY', vein, 0.7))

    # grime packed into creases: ambient occlusion, multiplied in
    ao = nodes.new('ShaderNodeAmbientOcclusion')
    ao.inputs['Distance'].default_value = 0.06
    ao.samples = 16
    crease = ramp(ao.outputs['AO'], [(0.25, (0.03, 0.025, 0.02, 1)), (0.95, (1, 1, 1, 1))])
    col = mix(col, crease, 1.0, 'MULTIPLY')

    # dirt rising from the feet, and smeared on in patches
    feet = band(sep.outputs['Z'], 0.0, 0.55, 0.9, 0.0)
    smear = ramp(noise(4.0, 6.0, 0.7).outputs['Fac'], [(0.55, (0, 0, 0, 1)), (0.72, (0.6, 0.6, 0.6, 1))])
    dirt_amt = math('MAXIMUM', math('MULTIPLY', feet, noise(7.0).outputs['Fac']), smear)
    col = mix(col, rgb(0.05, 0.04, 0.03), dirt_amt)
    links.new(col, bsdf.inputs['Base Color'])

    # roughness: dull and dry, wet and glossy in patches; dirt is matt
    wet = ramp(noise(3.5).outputs['Fac'], [(0.42, (0.42, 0.42, 0.42, 1)), (0.66, (0.74, 0.74, 0.74, 1))])
    links.new(mix(wet, rgb(0.9, 0.9, 0.9), dirt_amt), bsdf.inputs['Roughness'])

    # surface: pores, softly raised veins, loose creased skin
    b1 = nodes.new('ShaderNodeBump')
    b1.inputs['Strength'].default_value = 0.25
    b1.inputs['Distance'].default_value = 0.002
    links.new(noise(160.0, 4.0).outputs['Fac'], b1.inputs['Height'])
    b2 = nodes.new('ShaderNodeBump')
    b2.inputs['Strength'].default_value = 0.22
    b2.inputs['Distance'].default_value = 0.002
    links.new(vein, b2.inputs['Height'])
    links.new(b1.outputs['Normal'], b2.inputs['Normal'])
    creases = ridge(9.0, 0.06, 2.5)
    b3 = nodes.new('ShaderNodeBump')
    b3.inputs['Strength'].default_value = 0.2
    b3.inputs['Distance'].default_value = 0.004
    b3.invert = True
    links.new(math('MULTIPLY', creases, ramp(noise(2.8).outputs['Fac'], [(0.4, (0.1, 0.1, 0.1, 1)), (0.65, (1, 1, 1, 1))])), b3.inputs['Height'])
    links.new(b2.outputs['Normal'], b3.inputs['Normal'])
    b4 = nodes.new('ShaderNodeBump')  # lumpy, uneven flesh
    b4.inputs['Strength'].default_value = 0.25
    b4.inputs['Distance'].default_value = 0.01
    links.new(noise(18.0, 4.0, 0.6).outputs['Fac'], b4.inputs['Height'])
    links.new(b3.outputs['Normal'], b4.inputs['Normal'])

    # bones under the skin: ribs, vertebrae, collarbones (landmarks on the 2.3 m body)
    def gauss(v, r):  # exp(-(v/r)^2)
        q = math('DIVIDE', v, r)
        return math('EXPONENT', math('MULTIPLY', math('MULTIPLY', q, q), -1.0), 0.0)

    ax = math('ABSOLUTE', sep.outputs['X'], 0.0)
    # ribs: iso-lines of z + 0.5|x| (they slope down and out from the sternum), every 3 cm,
    # inside the ribcage, strongest low on the sides, gone over the sternum
    rib_z = math('ADD', sep.outputs['Z'], math('MULTIPLY', ax, 0.5))
    ribs = math('ADD', math('MULTIPLY', math('SINE', math('MULTIPLY', rib_z, 6.2832 / 0.03), 0.0), 0.5), 0.5)
    ribs = math('POWER', ribs, 2.5)
    cage = math('MULTIPLY', math('MULTIPLY', gauss(math('SUBTRACT', sep.outputs['Z'], 1.56), 0.11), gauss(ax, 0.2)),
                band(ax, 0.02, 0.075))  # strongest on the flanks, faint toward the breastbone
    cage = math('MULTIPLY', cage, band(sep.outputs['Z'], 1.72, 1.6))  # not under the collarbones
    # vertebrae: knuckles down the middle of the back
    spine = math('MULTIPLY', gauss(ax, 0.013), band(sep.outputs['Y'], 0.0, 0.04))
    spine = math('MULTIPLY', spine, math('ADD', math('MULTIPLY', math('SINE', math('MULTIPLY', sep.outputs['Z'], 6.2832 / 0.034), 0.0), 0.5), 0.5))
    spine = math('MULTIPLY', spine, math('MULTIPLY', band(sep.outputs['Z'], 1.2, 1.3), band(sep.outputs['Z'], 2.0, 1.9)))
    # collarbones: a ridge from the notch at the throat out to each shoulder
    clav = gauss(math('SUBTRACT', sep.outputs['Z'], math('ADD', math('MULTIPLY', ax, 0.08), 1.845)), 0.011)
    clav = math('MULTIPLY', clav, math('MULTIPLY', band(ax, 0.015, 0.035), band(ax, 0.2, 0.15)))
    clav = math('MULTIPLY', clav, band(sep.outputs['Y'], 0.0, -0.05))
    bones = math('MAXIMUM', math('MAXIMUM', math('MULTIPLY', ribs, cage), spine), clav)
    b5 = nodes.new('ShaderNodeBump')
    b5.inputs['Strength'].default_value = 0.85
    b5.inputs['Distance'].default_value = 0.012
    links.new(bones, b5.inputs['Height'])
    links.new(b4.outputs['Normal'], b5.inputs['Normal'])
    links.new(b5.outputs['Normal'], bsdf.inputs['Normal'])
    # the skin between the ribs collects grime
    col = mix(col, rgb(0.5, 0.48, 0.46), math('MULTIPLY', math('SUBTRACT', 1.0, ribs), math('MULTIPLY', cage, 0.25)), 'MULTIPLY')
    links.new(col, bsdf.inputs['Base Color'])

    # inside the mouth: a black, dry void (the mask comes from listener_sculpt)
    if 'mouth' in obj.data.color_attributes:
        attr = nodes.new('ShaderNodeVertexColor')
        attr.layer_name = 'mouth'
        void = attr.outputs['Color']
        col = mix(col, rgb(0.004, 0.003, 0.003), void)
        links.new(col, bsdf.inputs['Base Color'])
        links.new(mix(mix(wet, rgb(0.9, 0.9, 0.9), dirt_amt), rgb(1, 1, 1), void), bsdf.inputs['Roughness'])

    # bake targets
    img_node = nodes.new('ShaderNodeTexImage')
    for n in nodes:
        n.select = False
    img_node.select = True
    nodes.active = img_node
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for kind, name, extra in (
        ('DIFFUSE', 'listener_albedo', {'pass_filter': {'COLOR'}}),
        ('NORMAL', 'listener_normal', {}),
        ('ROUGHNESS', 'listener_rough', {}),
    ):
        img = bpy.data.images.new(name, RES, RES, alpha=False)
        if kind != 'DIFFUSE':
            img.colorspace_settings.name = 'Non-Color'
        img_node.image = img
        bpy.ops.object.bake(type=kind, margin=12, use_clear=True, **extra)
        img.filepath_raw = os.path.join(out_dir, name + '.jpg')
        img.file_format = 'JPEG'
        img.save()
        log('baked %s (%d bytes)' % (name, os.path.getsize(img.filepath_raw)))

    if 'mouth' in obj.data.color_attributes:
        obj.data.color_attributes.remove(obj.data.color_attributes['mouth'])
    # leave a plain material for the export; the game applies the maps itself
    for n in list(nodes):
        if n.type not in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL'):
            nodes.remove(n)
    bsdf.inputs['Base Color'].default_value = (0.4, 0.42, 0.4, 1)
    return True
