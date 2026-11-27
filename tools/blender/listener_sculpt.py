"""Sculpt the Listener's rest shape in code, after it is rigged and scaled.

Moving vertices after the skeleton is bound keeps every skin weight, so these
changes cost nothing at runtime. Coordinates are the final ones: metres, Z up,
feet on the floor, facing -Y, 2.3 m tall (see the measurements in
docs/ASSETS.md part E). If the body proportions in make_listener.py change,
the landmarks below must be measured again.

  - the jaw hangs open, dislocated and too long: a black, toothless gape
  - hollow cheeks and temples, sunken eye sockets
  - a starved belly that sinks in under the ribcage
Used by make_listener.py; not run on its own.
"""
import math

from mathutils import Matrix, Vector

# landmarks (measured on the 2.3 m body)
MOUTH_Z = 2.078  # where the lips meet
HINGE = Vector((0.0, -0.035, 2.105))  # jaw hinge, in front of the ears
JAW_ANGLE = math.radians(25)
JAW_DROP = 0.016  # beyond a real jaw: it is dislocated


def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def gauss(d, r):
    return math.exp(-(d / r) ** 2)


def lip_seam(mesh, log):
    """Height of the gap between the lips, by distance from the middle (bins of 4 mm)."""
    from mathutils.kdtree import KDTree

    co = [v.co for v in mesh.vertices]
    near = [set() for _ in co]
    for poly in mesh.polygons:  # vertices sharing a face are not a facing pair
        vs = list(poly.vertices)
        for i in vs:
            near[i].update(vs)
    idx = [i for i, p in enumerate(co) if abs(p.x) < 0.07 and MOUTH_Z - 0.02 < p.z < MOUTH_Z + 0.02 and p.y < -0.15]
    kd = KDTree(len(idx))
    for i in idx:
        kd.insert(co[i], i)
    kd.balance()
    bins = {}
    for i in idx:
        for _, j, d in kd.find_range(co[i], 0.004):
            if j <= i or j in near[i]:
                continue
            dz = co[i].z - co[j].z
            if abs(dz) < 0.6 * d:
                continue  # not one above the other
            x = abs(co[i].x + co[j].x) / 2
            bins.setdefault(round(x / 0.004) * 0.004, []).append((co[i].z + co[j].z) / 2)
    seam = {x: sum(zs) / len(zs) for x, zs in bins.items()}
    log('lip seam: %s' % ', '.join('%.3f:%.4f' % (x, z) for x, z in sorted(seam.items())))
    return seam


def sculpt(obj, log):
    mesh = obj.data
    mesh.update()
    verts = mesh.vertices
    normals = [v.normal.copy() for v in verts]
    moved = 0

    # soft tissue sinks: cheeks, temples, eye sockets (mirrored), the belly
    dents = [
        # centre (x, y, z), radius, depth
        ((0.068, -0.135, 2.088), 0.026, 0.008),  # cheek hollow
        ((0.088, -0.095, 2.205), 0.026, 0.005),  # temple
        ((0.038, -0.168, 2.163), 0.019, 0.004),  # eye socket
    ]
    for v, n in zip(verts, normals):
        p = v.co
        push = 0.0
        for (cx, cy, cz), r, depth in dents:
            d = (p - Vector((math.copysign(cx, p.x) if abs(p.x) > 0.002 else cx, cy, cz))).length
            push += depth * gauss(d, r)
        if push > 1e-5:
            p -= n * push
            moved += 1
        # the belly: hollow under the ribs, pulled back toward the spine
        if 1.25 < p.z < 1.5 and p.y < -0.01:
            w = gauss(p.z - 1.37, 0.065) * gauss(p.x, 0.1) * smooth(-0.01, -0.08, p.y)
            if w > 1e-3:
                p.y += 0.03 * w
                moved += 1

    # The lips: their contact surfaces lie a few millimetres apart and are not joined, so find
    # those facing pairs and split exactly between them (anything softer smears the upper lip).
    seam = lip_seam(mesh, log)
    corner = max(seam) if seam else 0.0

    def seam_z(x):
        if not seam:
            return MOUTH_Z
        k = min(seam, key=lambda sx: abs(sx - abs(x)))
        return seam[k]

    # The inside of the mouth: everything behind the front of the lips. Stored as a colour
    # attribute ('mouth', 0..1) so the bake can turn it into a black void.
    front = {}
    for v in verts:
        p = v.co
        if abs(p.x) < 0.05 and abs(p.z - MOUTH_Z) < 0.03 and p.y < -0.12:
            k = round(abs(p.x) / 0.004)
            front[k] = min(front.get(k, 0.0), p.y)
    mouth = [0.0] * len(verts)
    for i, v in enumerate(verts):
        p = v.co
        k = round(abs(p.x) / 0.004)
        if k in front and abs(p.x) < corner + 0.006 and MOUTH_Z - 0.03 < p.z < MOUTH_Z + 0.032 and -0.2 < p.y < -0.025:
            mouth[i] = smooth(front[k] + 0.003, front[k] + 0.009, p.y)
    before = [v.co.copy() for v in verts]

    # the jaw: everything below the lips, in front of the hinge and above the jaw line, swings
    # down about the hinge; the skin under the chin stretches
    jaw = 0
    for v in verts:
        p = v.co
        if p.z < 1.95 or p.z > MOUTH_Z + 0.02:
            continue
        sz = seam_z(p.x)
        if p.y < -0.16:
            # the lips are cut cleanly; past the corners the cheeks sag, the stretch spread over 6 cm
            cut = 1.0 if p.z < sz else 0.0
            sag = smooth(sz + 0.03, sz - 0.03, p.z)
            a = cut + (sag - cut) * smooth(corner - 0.006, corner + 0.014, abs(p.x))
        else:
            a = smooth(sz + 0.004, sz - 0.006, p.z)  # the inside of the mouth
        jaw_line = 2.015 + (min(-0.03, max(-0.17, p.y)) + 0.17) * (0.05 / 0.14)
        b = smooth(jaw_line - 0.03, jaw_line + 0.004, p.z)
        c = smooth(0.0, -0.05, p.y)
        w = a * b * c
        if w < 1e-3:
            continue
        rot = Matrix.Rotation(JAW_ANGLE * w, 4, 'X')
        rel = p - HINGE
        p[:] = HINGE + (rot @ rel)
        p.z -= JAW_DROP * w
        p.y += 0.008 * w
        jaw += 1
    # skin torn into strands at the corners of the mouth: whatever stretched far is in shadow too
    for e in mesh.edges:
        i, j = e.vertices
        was = (before[i] - before[j]).length
        if was > 1e-6 and (verts[i].co - verts[j].co).length / was > 2.2:
            for k in (i, j):
                b = before[k]
                fk = round(abs(b.x) / 0.004)
                if abs(b.z - MOUTH_Z) < 0.012 and abs(b.x) < corner + 0.004 and fk in front and b.y > front[fk] + 0.0015:
                    mouth[k] = max(mouth[k], 0.9)
    attr = mesh.color_attributes.new('mouth', 'FLOAT_COLOR', 'POINT')
    for i, m in enumerate(mouth):
        attr.data[i].color = (m, m, m, 1.0)
    mesh.update()
    log('sculpt: %d soft-tissue vertices, %d jaw vertices' % (moved, jaw))
