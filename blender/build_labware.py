"""ChemLab labware (Blender 4.x/5.x): 100/250 mL beakers, test tube, 100 mL flask, 50 mL cylinder, iron nail, 25 mL burette, 10 mL pipette → .blend + GLBs (+ optional PNG stills).

  blender -b --factory-startup --python-exit-code 1 -P blender/build_labware.py [-- --png <dir>]

Units: 1 Blender unit = 100 mm, the scale of the app's 3D bench (S = 0.01), so a GLB drops in without rescaling.
Sizes and graduation heights are read from src/dlab/data/equipment.js: the marks always agree with the engine.
No textures: the site's CSP (connect-src 'self') blocks the blob: fetches GLTFLoader uses for embedded images.
"""
import bisect, json, math, subprocess, sys
from pathlib import Path
import bpy, bmesh
from mathutils import Vector, noise

ROOT = Path(__file__).resolve().parent.parent
GLB = ROOT / 'src/dlab/models'
S = 0.01
SPEC = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', '''
import { EQUIPMENT, halfWidthAt, innerHeight, levelForVolume } from './src/dlab/data/equipment.js'
import { REAGENT_BY_ID } from './src/dlab/data/materials.js'
const marks = (t, step, max) => {
  const out = []
  for (let mL = step; mL <= max; mL += step) out.push([mL, levelForVolume(t, mL) + 2])
  return out
}
const one = (t, step, max) => ({
  r: halfWidthAt(EQUIPMENT[t], 30), H: innerHeight(EQUIPMENT[t]), w: EQUIPMENT[t].w,
  ...(step ? { marks: marks(t, step, max) } : {})
})
const f = EQUIPMENT.flask
const flask = {
  r0: halfWidthAt(f, 0), rNeck: halfWidthAt(f, innerHeight(f)),
  neckY: f.h * 0.62, H: innerHeight(f), marks: marks('flask', 25, 75)
}
console.log(JSON.stringify({
  beaker100: one('beaker100', 5, 80), beaker250: one('beaker250', 10, 200),
  tube: one('testTube'), flask, cylinder: one('cylinder', 1, 49),
  feDensity: REAGENT_BY_ID.fe.density
}))
'''], cwd=ROOT))


def material(name, color, rough=0.4, metal=0.0, transmission=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Transmission Weight'].default_value = transmission
    b.inputs['IOR'].default_value = 1.47 if transmission else 1.5  # borosilicate glass
    return m


def add_object(name, coll, verts, faces, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata([[c * S for c in v] for v in verts], [], faces)
    me.materials.append(mat)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def lathe(profile, seg, shape=None):
    """Revolve (r, z) mm around Z; a point with r = 0 becomes a single pole vertex. shape(x, y, z) may displace."""
    verts, rings = [], []
    for r, z in profile:
        if r < 1e-6:
            rings.append([len(verts)])
            verts.append((0, 0, z))
            continue
        rings.append(list(range(len(verts), len(verts) + seg)))
        for i in range(seg):
            a = 2 * math.pi * i / seg
            p = (r * math.cos(a), r * math.sin(a), z)
            verts.append(shape(*p) if shape else p)
    faces = []
    for A, B in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            q = [A[i % len(A)], A[j % len(A)], B[j % len(B)], B[i % len(B)]]
            faces.append(list(dict.fromkeys(q)))
    return verts, faces


def lathe_loop(profile, seg, shape=None):
    """Revolve a closed (r, z) loop (all r > 0) around Z into a watertight torus-topology mesh."""
    verts, rings = [], []
    for r, z in profile:
        assert r > 1e-6, f'lathe_loop requires r > 0, got {r} at z={z}'
        rings.append(list(range(len(verts), len(verts) + seg)))
        for i in range(seg):
            a = 2 * math.pi * i / seg
            p = (r * math.cos(a), r * math.sin(a), z)
            verts.append(shape(*p) if shape else p)
    faces = []
    for A, B in zip(rings, rings[1:] + [rings[0]]):
        for i in range(seg):
            j = (i + 1) % seg
            faces.append([A[i], A[j], B[j], B[i]])
    return verts, faces


def merge_parts(parts):
    verts, faces = [], []
    for pv, pf in parts:
        base = len(verts)
        verts.extend(pv)
        faces.extend([[base + i for i in f] for f in pf])
    return verts, faces


def rot_z_to_x(verts, faces, cx=0.0, cy=0.0, cz=0.0):
    return [(z + cx, y + cy, -x + cz) for x, y, z in verts], faces


def rot_z_to_y(verts, faces, cx=0.0, cy=0.0, cz=0.0):
    return [(x + cx, z + cy, -y + cz) for x, y, z in verts], faces


def loft_closed(sections):
    """Loft a sequence of K-point cross-sections into a watertight closed mesh with capped ends."""
    k = len(sections[0])
    verts, faces = [], []
    for sec in sections:
        assert len(sec) == k
        verts.extend(sec)
    for m in range(len(sections) - 1):
        a, b = m * k, (m + 1) * k
        for i in range(k):
            j = (i + 1) % k
            faces.append([a + i, a + j, b + j, b + i])
    if k == 4:
        b = (len(sections) - 1) * 4
        faces.append([3, 2, 1, 0])
        faces.append([b, b + 1, b + 2, b + 3])
    else:
        for idx, rev in ((0, True), (len(sections) - 1, False)):
            base = idx * k
            c = tuple(sum(p[d] for p in sections[idx]) / k for d in range(3))
            ci = len(verts)
            verts.append(c)
            for i in range(k):
                j = (i + 1) % k
                faces.append([ci, base + j, base + i] if rev else [ci, base + i, base + j])
    return verts, faces


def make_knurl(z0, z1, lobes=8, depth=0.05):
    def knurl(x, y, z):
        if z0 <= z <= z1:
            k = 1.0 + depth * math.cos(lobes * math.atan2(y, x))
            return (x * k, y * k, z)
        return (x, y, z)
    return knurl


def arc(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def make_spout(top, out=4.6, lift=1.1, span=12, half_angle=0.5):
    def spout(x, y, z):
        t = max(0, 1 - (top + 1 - z) / span)
        k = max(0, 1 - abs(math.atan2(y, -x)) / half_angle)
        b = k * k * (3 - 2 * k) * t * t
        rr = math.hypot(x, y)
        return (x * (rr + out * b) / rr, y * (rr + out * b) / rr, z + lift * b)
    return spout


def wrap_cyl(R):
    def wrap(s, z, lift):
        a = s / R
        return ((R + lift) * math.sin(a), -(R + lift) * math.cos(a), z)
    return wrap


def wrap_cone(r_at_z, slope):
    inv = 1 / math.hypot(1, slope)

    def wrap(s, z, lift):
        r = r_at_z(z)
        a = s / r
        rl = r + lift * inv
        return (rl * math.sin(a), -rl * math.cos(a), z - lift * slope * inv)
    return wrap


def enamel_layer(name, coll, mat, wrap, bars, labels, g, lift, text_offset=0.12, min_seg=1, res=3):
    """Single enamel markings sheet wrapped on an outer wall. Arc position s (mm) runs left → right from front (−Y)."""
    verts, faces = [], []
    for s0, s1, z, h in bars:
        n = max(min_seg, round((s1 - s0) / 2.2))
        base = len(verts)
        for i in range(n + 1):
            s = s0 - g + (s1 - s0 + 2 * g) * i / n
            verts.extend([wrap(s, z - h / 2 - g, lift), wrap(s, z + h / 2 + g, lift)])
        faces.extend([(base + 2 * i, base + 2 * i + 2, base + 2 * i + 3, base + 2 * i + 1) for i in range(n)])
    for body, s, z, size in labels:
        cu = bpy.data.curves.new('txt', 'FONT')
        cu.body, cu.size, cu.align_y, cu.resolution_u, cu.offset = body, size, 'CENTER', res, text_offset + g
        ob = bpy.data.objects.new('txt', cu)
        bpy.context.scene.collection.objects.link(ob)
        bpy.context.view_layer.update()
        me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        base = len(verts)
        verts.extend([wrap(s + v.co.x, z + v.co.y, lift) for v in me.vertices])
        faces.extend([[base + i for i in p.vertices] for p in me.polygons])
        bpy.data.objects.remove(ob)
    ob = add_object(name, coll, verts, faces, mat)
    # from_pydata/recalc leave flat sheets with arbitrary facing: turn every face outwards.
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for f in bm.faces:
        f.normal_update()
        c = f.calc_center_median()
        if f.normal.dot(Vector((c.x, c.y, 0))) < 0:
            f.normal_flip()
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def enamel_scale(prefix, coll, mats, wrap, bars, labels, grow=0.32, text_offset=0.12, min_seg=1, res=3):
    """Enamel scale + halo wrapped on an outer wall. Arc position s (mm) runs left → right seen from the front (−Y)."""
    # Dark figures on a thin white edge read against the bright wall, the grey bench and any solution colour.
    enamel_layer(f'{prefix}Halo', coll, mats['halo'], wrap, bars, labels, grow, 0.12, text_offset, min_seg, res)
    enamel_layer(f'{prefix}Marks', coll, mats['ink'], wrap, bars, labels, 0, 0.2, text_offset, min_seg, res)


def beaker(prefix, spec, major_step, coll, mats):
    r, H = spec['r'], spec['H']
    R, top = r + 1.3, H + 2
    zs = (12, top - 12, top - 8, top - 5, top - 3)
    profile = [(0, 0.7), (R - 6, 0.6), (R - 4.4, 0.05)] + arc(R - 3, 3, 3, -90, 0, 6)
    profile += [(R, z) for z in zs]
    profile += [(R + 0.35, top - 1.2)] + arc(R + 0.1, top + 0.1, 0.95, -20, 200, 8)  # fire-polished rolled rim
    profile += [(r, z) for z in reversed(zs)] + arc(r - 1.6, 3.6, 1.6, 0, -90, 5) + [(0, 2)]
    glass = add_object(f'{prefix}Glass', coll, *lathe(profile, 64, make_spout(top)), mats['glass'])
    bars = [(-14.5, -5.5 if mL % major_step == 0 else -9.5, z, 0.6 if mL % major_step == 0 else 0.42) for mL, z in spec['marks']]
    labels = [(str(mL), -4.2, z, 6) for mL, z in spec['marks'] if mL % major_step == 0]
    labels.append(('mL', -4.2, spec['marks'][-1][1] + 5.6, 4.4))
    enamel_scale(prefix, coll, mats, wrap_cyl(R), bars, labels)
    return glass


def flask(coll, mats):
    spec = SPEC['flask']
    r0, r_neck, neck_y, H = spec['r0'], spec['rNeck'], spec['neckY'], spec['H']
    t, top, z_neck = 1.3, H + 2, neck_y + 2
    r_outer_neck = r_neck + t
    slope = (r_neck - r0) / neck_y  # dr/dz on the cone (< 0)
    alpha = math.atan(-slope)
    alpha_deg = math.degrees(alpha)
    ca, sa = math.cos(alpha), math.sin(alpha)
    r_cone_out = lambda z: r0 + t / ca + slope * (z - 2)
    # Bottom corner fillets tangent to floor + cone; concentric shoulder fillets keep wall thickness = t.
    rf_in, rf_out = 2.0, 3.5
    cx_in = r0 - rf_in * (1 + sa) / ca
    cx_out = r_cone_out(0) - rf_out * (1 + sa) / ca
    rs_in, rs_out = 6.0, 6.0 - t
    cx_s, cz_s = r_neck + rs_in, z_neck + rs_in * math.tan(alpha / 2)

    profile = [(0, 0.7), (cx_out - 3.0, 0.6), (cx_out - 1.4, 0.05)] + arc(cx_out, rf_out, rf_out, -90, alpha_deg, 6)
    profile += [(r_cone_out(z), z) for z in (14, 34, 48)]
    profile += arc(cx_s, cz_s, rs_out, 180 + alpha_deg, 180, 5)
    profile += [(r_outer_neck, 68), (r_outer_neck, top - 5), (r_outer_neck + 0.45, top - 1.6)]
    profile += arc(r_outer_neck + 0.2, top + 0.05, 1.0, -25, 200, 8)  # rolled beaded lip, no spout
    profile += [(r_neck, top - 2.5), (r_neck, 68)] + arc(cx_s, cz_s, rs_in, 180, 180 + alpha_deg, 5)
    profile += [(r0 + slope * (z - 2), z) for z in (48, 34, 14)]
    profile += arc(cx_in, 2 + rf_in, rf_in, alpha_deg, -90, 5) + [(0, 2)]

    glass = add_object('FlaskGlass', coll, *lathe(profile, 56), mats['glass'])
    bars = [(-12.0, -4.5, z, 0.6) for _, z in spec['marks']]
    labels = [(str(mL), -3.2, z, 5.2) for mL, z in spec['marks']]
    labels.append(('mL', -3.2, spec['marks'][-1][1] + 5.2, 4.0))
    enamel_scale('Flask', coll, mats, wrap_cone(r_cone_out, slope), bars, labels, grow=0.28, text_offset=0.10)
    return glass


def cylinder(coll, mats):
    spec = SPEC['cylinder']
    r, H, w = spec['r'], spec['H'], spec['w']
    R, top, r_hex = r + 1.3, H + 2, w * 1.0
    zs = (4.5, top - 10, top - 6, top - 3.5, top - 1.8)
    # Hexagonal foot (z = 0..4) transitions to circular tube at z = 4 via nested non-overlapping rings.
    profile = [(0, 0.35), (r_hex - 4.0, 0.3), (r_hex - 2.2, 0), (r_hex - 0.7, 0),
               (r_hex, 0.7), (r_hex, 3.2), (r_hex - 0.8, 4), (r_hex - 2.4, 4), (R + 0.5, 4), (R, 4)]
    profile += [(R, z) for z in zs]
    profile += [(R + 0.25, top - 1.0)] + arc(R - 0.05, top + 0.05, 0.78, -20, 200, 8)
    profile += [(r, z) for z in reversed(zs[1:])] + [(r, 6)] + arc(r - 1.4, 3.4, 1.4, 0, -90, 5) + [(0, 2)]
    spout = make_spout(top, out=2.8, lift=0.8, span=10, half_angle=0.55)
    c30 = math.cos(math.pi / 6)

    def foot_and_spout(x, y, z):
        if z <= 4.05 and math.hypot(x, y) > R + 2:
            da = (math.atan2(y, x) % (math.pi / 3)) - math.pi / 6
            k = c30 / math.cos(da)
            return (x * k, y * k, z)
        return spout(x, y, z)
    glass = add_object('CylinderGlass', coll, *lathe(profile, 48, foot_and_spout), mats['glass'])
    bars = [(-8.5, -2.2 if mL % 10 == 0 else -4.0 if mL % 5 == 0 else -5.5, z,
             0.48 if mL % 10 == 0 else 0.36 if mL % 5 == 0 else 0.28) for mL, z in spec['marks']]
    labels = [(str(mL), -1.2, z, 4.0) for mL, z in spec['marks'] if mL % 10 == 0]
    labels.append(('mL', -1.2, dict(spec['marks'])[45], 3.4))
    enamel_scale('Cylinder', coll, mats, wrap_cyl(R), bars, labels, grow=0.22, text_offset=0.08, min_seg=2)
    return glass


def tube(coll, mats):
    r, H = SPEC['tube']['r'], SPEC['tube']['H']
    R, c, top = r + 1, 2 + r, H + 2
    profile = arc(0, c, R + 0.15, -90, -20, 9)
    profile[0] = (0, profile[0][1])
    profile += [(R, c + 1.5), (R, top - 6), (R + 0.25, top - 3), (R + 0.9, top - 1.2)] + arc(R + 0.75, top, 0.75, -30, 180, 7)  # flared, beaded lip
    profile += [(r + 0.3, top - 2), (r, top - 6), (r, c)] + arc(0, c, r, -10, -90, 9)
    profile[-1] = (0, 2)
    return add_object('TubeGlass', coll, *lathe(profile, 40), mats['glass'])


def nail(coll, mats):
    """A 2 g nail: 34 mm long as in the 2D view, and its volume is the real one for 2 g of iron (checked below)."""
    L, r = 34.0, 1.57
    profile = [(0, 0)] + [(r * k, 5.2 * k) for k in (0.12, 0.3, 0.5, 0.7, 0.86, 0.96)]
    z = 5.6
    while z < L - 7:
        profile.append((r, z))
        z += 0.62
    for i in range(5):  # grip grooves under the head
        z0 = L - 6.6 + i * 1.05
        profile += [(r, z0), (r * 0.9, z0 + 0.22), (r, z0 + 0.5)]
    profile += [(r * 1.08, L - 1.25), (2.9, L - 1.05), (3.2, L - 0.8), (3.2, L - 0.35), (2.95, L - 0.1), (2.2, L), (1.1, L + 0.03), (0, L + 0.03)]

    def point(x, y, z):  # square-cut (diamond) point blending into the round shank
        if z >= 5.6:
            return (x, y, z)
        k = 1 - z / 5.6
        a = math.atan2(y, x)
        sq = 0.82 / max(abs(math.cos(a)), abs(math.sin(a)))
        f = 1 + (sq - 1) * min(1, k * 2.2)
        return (x * f, y * f, z)
    ob = add_object('Nail', coll, *lathe(profile, 20, point), mats['iron'])
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    volume = bm.calc_volume() / S ** 3
    bm.free()
    want = 2 / SPEC['feDensity'] * 1000
    print(f'NAIL volume {volume:.1f} mm3, 2 g of iron = {want:.1f} mm3')
    assert abs(volume / want - 1) < 0.04

    # Copper nucleation order, baked per vertex: rank 0 is coated first, 1 last, and ranks are equalised by surface
    # area, so "rank < f" covers the fraction f of the nail. The app compares it with the engine's coatCoverage().
    score = []
    for v in me.vertices:
        p = Vector(v.co) / S
        n = noise.fractal(p * 0.42, 1.0, 2.0, 4) + 0.5 * noise.noise(p * 1.7)
        edge = 0.5 if p.z < 4 or p.z > L - 1.4 else 0.25 if p.z > L - 6.8 else 0  # point, head edge, cold-worked grooves
        score.append(n + edge)
    # Equalise what is DRAWN: the surface interpolates between vertices, so ranks are remapped through the area
    # distribution of sampled points, repeatedly until "rank < f" really covers f of the area.
    me.calc_loop_triangles()
    bary = [((i + 1 / 3) / 5, (j + 1 / 3) / 5) for i in range(5) for j in range(5 - i)]
    tris = [(t.area, tuple(t.vertices)) for t in me.loop_triangles]
    rank = score
    for _ in range(12):
        samples = sorted((rank[a] * (1 - u - v) + rank[b] * u + rank[c] * v, w) for w, (a, b, c) in tris for u, v in bary)
        values, cdf, acc = [v for v, _ in samples], [0.0], 0.0
        for _, w in samples:
            acc += w
            cdf.append(acc)
        rank = [cdf[bisect.bisect_left(values, k)] / acc for k in rank]
    attr = me.color_attributes.new('Nucleation', 'FLOAT_COLOR', 'POINT')
    for i, k in enumerate(rank):
        attr.data[i].color = (k, k, k, 1)
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = 0
    return ob


def burette(coll, mats):
    """25 mL burette (origin at outlet tip z=0, total height 220 mm, linear scale z = 205 - 6*V)."""
    r_in, r_out, z_tap, z_clamp = 7.3, 8.5, 32.0, 190.0

    # 1. buretteGlass: drawn-out tip (0..25), stopcock barrel at z=32, graduated tube (55..205), flared top at 220.
    v_profile = [
        (1.15, 0.0), (1.45, 0.35), (1.75, 5.0), (2.3, 12.0), (3.15, 19.0), (4.0, 24.5),
        (4.1, 28.0), (2.5, 29.0), (2.5, 35.0), (4.1, 36.0),
        (4.1, 41.5), (4.5, 44.0), (5.7, 47.0), (7.3, 50.0), (8.25, 52.8), (r_out, 55.0),
        (r_out, 205.0), (r_out, 213.5), (8.85, 215.8), (9.75, 218.2),
        *arc(9.85, 219.35, 0.65, -20, 200, 4),
        (8.55, 218.0), (7.65, 215.8), (r_in, 213.5),
        (r_in, 205.0), (r_in, 55.0),
        (7.05, 52.8), (6.1, 50.0), (4.5, 47.0), (3.1, 44.0), (2.4, 41.0),
        (1.3, 35.0), (1.3, 29.0),
        (2.1, 24.5), (1.6, 17.0), (1.0, 7.0), (0.65, 0.35), (0.85, 0.0),
    ]
    b_profile = [
        (4.0, -9.5), (5.5, -9.5), (6.0, -8.8), (5.5, -7.8),
        (6.3, 7.8), (6.8, 8.8), (6.3, 9.5), (4.8, 9.5),
        (4.6, 9.0), (3.7, -9.0),
    ]
    glass = add_object(
        'buretteGlass', coll,
        *merge_parts([lathe_loop(v_profile, 28), rot_z_to_x(*lathe_loop(b_profile, 20), cz=z_tap)]),
        mats['glass'],
    )

    # 2. buretteMarks + buretteHalo: linear scale z = 205 - 6*V (0 at top, 25 at bottom), facing -Y like cylinder.
    bars, labels = [], []
    for i in range(51):  # 0.0 to 25.0 mL in 0.5 mL steps
        v = i * 0.5
        z = 205.0 - 6.0 * v
        if i % 10 == 0:
            bars.append((-6.8, -1.4, z, 0.44))
            labels.append((str(int(v)), -0.6, z, 3.8))
        elif i % 2 == 0:
            bars.append((-6.8, -3.0, z, 0.34))
        else:
            bars.append((-6.8, -4.4, z, 0.24))
    labels.append(('mL', -0.6, 210.8, 3.0))
    enamel_scale('burette', coll, mats, wrap_cyl(r_out), bars, labels, grow=0.20, text_offset=0.07, min_seg=1, res=2)

    # 3. buretteTap: tapered PTFE stopcock plug + retaining nut + wing handle; origin on X plug axis at (0, 0, 32).
    plug_profile = [
        (0.0, -13.2), (2.4, -13.2), (2.7, -12.8), (2.7, -9.8),
        (3.65, -9.5), (4.55, 9.5), (4.9, 10.0), (4.9, 12.2), (4.4, 12.6), (0.0, 12.6),
    ]
    nut_profile = [
        (0.0, -14.8), (4.6, -14.8), (5.4, -14.3), (5.4, -11.0),
        (4.5, -10.8), (5.5, -10.5), (5.5, -9.6), (0.0, -9.6),
    ]
    handle_stations = [
        (-11.5, 13.8, 18.8, 1.3),
        (-10.0, 13.0, 19.6, 1.9),
        (-4.0, 12.6, 18.6, 2.0),
        (0.0, 11.8, 18.2, 2.6),
        (4.0, 12.6, 18.6, 2.0),
        (10.0, 13.0, 19.6, 1.9),
        (11.5, 13.8, 18.8, 1.3),
    ]
    handle_secs = []
    for y, x0, x1, hz in handle_stations:
        c = min(0.8, hz * 0.4)
        handle_secs.append([
            (x0, y, -hz * 0.55), (x0 + c, y, -hz), (x1 - c, y, -hz), (x1, y, -hz * 0.55),
            (x1, y, hz * 0.55), (x1 - c, y, hz), (x0 + c, y, hz), (x0, y, hz * 0.55),
        ])
    tap = add_object(
        'buretteTap', coll,
        *merge_parts([
            rot_z_to_x(*lathe(plug_profile, 16)),
            rot_z_to_x(*lathe(nut_profile, 16, make_knurl(-14.35, -10.95, lobes=8, depth=0.05))),
            loft_closed(handle_secs),
        ]),
        mats['ptfe'],
    )
    tap.location = (0.0, 0.0, z_tap * S)

    # 4. buretteClamp: two curved jaws + rubber pads gripping tube at z=190, hub + thumbscrew, 60 mm rod along +Y.
    clamp_parts = []
    for side in (-1, 1):
        # Rubber grip pad hugging the tube (r = 8.55..10.1 mm), leaving front (-Y) scale clear.
        pad_secs = []
        for idx, deg in enumerate((38, 52, 68, 84, 100, 116, 130, 142)):
            a = math.radians(deg)
            ux, uy = side * math.sin(a), -math.cos(a)
            r0 = r_out + 0.05
            r1 = 9.7 if idx in (0, 7) else 10.1
            z0, z1 = z_clamp - 4.6, z_clamp + 4.6
            pad_secs.append([(ux * r0, uy * r0, z0), (ux * r1, uy * r1, z0), (ux * r1, uy * r1, z1), (ux * r0, uy * r0, z1)])
        clamp_parts.append(loft_closed(pad_secs))

        # Curved metal jaw arm wrapping outside the pad and sweeping back into the clamp hub.
        jaw_pts = []
        for deg in (42, 66, 90, 114, 138):
            a = math.radians(deg)
            ux, uy = side * math.sin(a), -math.cos(a)
            jaw_pts.append(((ux * 10.0, uy * 10.0), (ux * 12.4, uy * 12.4)))
        jaw_pts.extend([
            ((side * 4.5, 11.5), (side * 6.8, 12.6)),
            ((side * 3.2, 16.0), (side * 5.6, 16.5)),
            ((side * 2.8, 21.0), (side * 5.2, 21.0)),
        ])
        z0, z1 = z_clamp - 3.5, z_clamp + 3.5
        clamp_parts.append(loft_closed([
            [(p0[0], p0[1], z0), (p1[0], p1[1], z0), (p1[0], p1[1], z1), (p0[0], p0[1], z1)]
            for p0, p1 in jaw_pts
        ]))

    def hub_sec(y, hx, hz, c):
        return [
            (-hx, y, z_clamp - hz + c), (-hx + c, y, z_clamp - hz),
            (hx - c, y, z_clamp - hz), (hx, y, z_clamp - hz + c),
            (hx, y, z_clamp + hz - c), (hx - c, y, z_clamp + hz),
            (-hx + c, y, z_clamp + hz), (-hx, y, z_clamp + hz - c),
        ]
    clamp_parts.append(loft_closed([
        hub_sec(15.5, 5.6, 4.6, 1.0), hub_sec(16.5, 6.5, 5.5, 1.2),
        hub_sec(24.0, 6.5, 5.5, 1.2), hub_sec(25.0, 5.4, 4.6, 1.0),
    ]))
    screw_profile = [
        (0.0, 6.0), (2.0, 6.0), (2.0, 10.4), (4.4, 10.7), (4.4, 14.2), (3.8, 14.6), (0.0, 14.6),
    ]
    clamp_parts.append(rot_z_to_x(*lathe(screw_profile, 12, make_knurl(10.6, 14.3, lobes=6, depth=0.06)), cy=20.5, cz=z_clamp))
    rod_profile = [
        (0.0, 24.2), (4.8, 24.2), (4.8, 27.5), (3.8, 27.8), (3.8, 84.5), (3.3, 85.0), (0.0, 85.0),
    ]
    clamp_parts.append(rot_z_to_y(*lathe(rod_profile, 14), cz=z_clamp))
    add_object('buretteClamp', coll, *merge_parts(clamp_parts), mats['metal'])
    return glass


def pipette(coll, mats):
    """10 mL graduated pipette (origin at tip z=0, total height 150 mm including bulb, marks z=25..115)."""
    r_in, r_out = 3.0, 4.0

    # 1. pipetteGlass: drawn-out tip (0..22), graduated cylinder (22..126), open rounded top inside bulb collar.
    g_profile = [
        (0.95, 0.0), (1.15, 0.25), (1.45, 4.0), (2.1, 10.0), (3.1, 16.5), (3.85, 20.5), (r_out, 22.5),
        (r_out, 25.0), (r_out, 115.0), (r_out, 125.0),
        (4.2, 125.8), (4.05, 126.4), (3.5, 126.6), (r_in, 126.2),
        (r_in, 115.0), (r_in, 25.0), (2.9, 21.0),
        (2.2, 16.5), (1.4, 10.0), (0.85, 4.0), (0.55, 0.25), (0.7, 0.0),
    ]
    glass = add_object('pipetteGlass', coll, *lathe_loop(g_profile, 24), mats['glass'])

    # 2. pipetteMarks: 0..10 mL linear scale from z=25 to z=115 (0 at top, 10 at bottom), numbered every 2 mL.
    bars, labels = [], []
    for i in range(21):  # 0.0 to 10.0 mL in 0.5 mL steps
        v = i * 0.5
        z = 115.0 - 9.0 * v
        if i % 4 == 0:
            bars.append((-3.4, -0.6, z, 0.34))
            labels.append((str(int(v)), -0.2, z, 2.5))
        elif i % 2 == 0:
            bars.append((-3.4, -1.4, z, 0.26))
        else:
            bars.append((-3.4, -2.1, z, 0.20))
    labels.append(('mL', -0.2, 118.8, 1.9))
    enamel_layer('pipetteMarks', coll, mats['ink'], wrap_cyl(r_out), bars, labels, 0, 0.14, text_offset=0.06, min_seg=2, res=2)

    # 3. pipetteBulb: rubber bulb seated over the top of the glass tube, apex at z = 150 mm.
    bulb_profile = [
        (0.0, 127.0), (3.8, 127.0), (4.25, 126.0), (4.08, 121.8),
        (4.6, 121.5), (5.2, 122.0), (5.25, 122.9), (4.95, 123.6),
        (4.95, 126.5), (5.2, 128.0),
        (6.4, 130.5), (7.9, 133.5), (8.9, 136.8), (9.2, 140.0),
        (8.8, 143.2), (7.6, 146.0), (5.6, 148.2), (3.0, 149.55), (0.0, 150.0),
    ]
    add_object('pipetteBulb', coll, *lathe(bulb_profile, 24), mats['rubber'])
    return glass


def export(coll, name):
    for ob in coll.objects:
        if ob.name.endswith('Glass'):
            bm = bmesh.new()
            bm.from_mesh(ob.data)
            bad = [e for e in bm.edges if len(e.link_faces) != 2]
            vol = bm.calc_volume(signed=True)
            bm.free()
            assert not bad, f'{ob.name}: {len(bad)} non-manifold edges'
            assert vol > 0, f'{ob.name}: inward normals (signed volume {vol})'
    bpy.ops.object.select_all(action='DESELECT')
    for ob in coll.objects:
        ob.select_set(True)
    bpy.context.view_layer.update()
    path = GLB / f'{name}.glb'
    kw = dict(filepath=str(path), export_format='GLB', use_selection=True, export_yup=True, export_texcoords=False,
              export_materials='NONE', export_animations=False, export_skins=False, export_morph=False,
              export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True, export_all_vertex_colors=False)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties
    bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in props})
    tris = sum(len(p.vertices) - 2 for ob in coll.objects for p in ob.data.polygons)
    pts = [(ob.matrix_world @ v.co) / S for ob in coll.objects for v in ob.data.vertices]
    lo = [min(p[i] for p in pts) for i in range(3)]
    hi = [max(p[i] for p in pts) for i in range(3)]
    sz = [hi[i] - lo[i] for i in range(3)]
    print(f'GLB {name}: {path.stat().st_size} bytes, {tris} triangles, '
          f'bbox mm ({lo[0]:.1f}..{hi[0]:.1f}, {lo[1]:.1f}..{hi[1]:.1f}, {lo[2]:.1f}..{hi[2]:.1f}) '
          f'[{sz[0]:.1f}x{sz[1]:.1f}x{sz[2]:.1f}]')


def coat_nodes(mat, coverage):
    """Still renders only: the same rank < coverage rule the app's shader uses."""
    nt = mat.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    at = nt.nodes.new('ShaderNodeVertexColor')
    at.layer_name = 'Nucleation'
    lt = nt.nodes.new('ShaderNodeMapRange')
    lt.inputs['From Min'].default_value, lt.inputs['From Max'].default_value = coverage + 0.04, coverage - 0.04
    nt.links.new(at.outputs['Color'], lt.inputs['Value'])
    for key, iron, copper in (('Base Color', (0.33, 0.35, 0.38, 1), (0.50, 0.13, 0.05, 1)), ('Roughness', 0.34, 0.8), ('Metallic', 1, 0.35)):
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA' if key == 'Base Color' else 'FLOAT'
        sock = [s for s in mix.inputs if s.enabled]
        sock[1].default_value, sock[2].default_value = iron, copper
        nt.links.new(lt.outputs['Result'], sock[0])
        nt.links.new(next(s for s in mix.outputs if s.enabled), b.inputs[key])


def stills(out, colls):
    """Transparent PNGs for a 2D comparison (Cycles)."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 96
    sc.cycles.use_denoising = True
    sc.render.film_transparent = sc.cycles.film_transparent_glass = True
    sc.view_settings.view_transform = 'Standard'
    w = sc.world or bpy.data.worlds.new('World')
    sc.world = w
    w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.55, 0.6, 0.66, 1)
    for x, energy, size in ((-1.6, 22, 0.5), (1.7, 12, 0.3)):
        la = bpy.data.lights.new('Softbox', 'AREA')
        la.energy, la.shape, la.size, la.size_y = energy, 'RECTANGLE', size, 1.6
        ob = bpy.data.objects.new('Softbox', la)
        ob.location = (x, -1.1, 1.1)
        ob.rotation_euler = (Vector((0, 0, 0.4)) - ob.location).to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(ob)
    cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
    cam.data.type = 'ORTHO'
    cam.rotation_euler = (math.radians(86), 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam
    for name, coll, h, px, cov in (('beaker100', 'Beaker100', 78, (640, 780), None),
                                   ('beaker250', 'Beaker250', 100, (860, 1000), None),
                                   ('testTube', 'TestTube', 116, (240, 1160), None),
                                   ('flask', 'Flask', 94, (680, 940), None),
                                   ('cylinder', 'Cylinder', 138, (600, 1380), None),
                                   ('burette', 'Burette', 232, (480, 1392), None),
                                   ('pipette', 'Pipette', 160, (300, 1200), None),
                                   *((f'nail-cu{round(c * 100):03d}', 'Nail', 37, (200, 740), c) for c in (0, 0.4, 1))):
        for k, c in colls.items():
            c.hide_render = k != coll
        if cov is not None:
            m = material(f'NailStill{name}', (0.3, 0.3, 0.3))
            coat_nodes(m, cov)
            colls['Nail'].objects[0].data.materials[0] = m
        cam.data.ortho_scale = h * S
        cam.location = (0, -3, h * S * 0.46 + 3 * math.tan(math.radians(4)))
        sc.render.resolution_x, sc.render.resolution_y = px
        sc.render.filepath = str(Path(out).resolve() / f'{name}.png')
        bpy.ops.render.render(write_still=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    GLB.mkdir(parents=True, exist_ok=True)
    mats = {'glass': material('Borosilicate', (0.96, 0.99, 0.98), 0.02, 0, 1), 'ink': material('EnamelInk', (0.03, 0.09, 0.17), 0.6),
            'halo': material('EnamelHalo', (0.95, 0.96, 0.97), 0.6), 'iron': material('Iron', (0.33, 0.35, 0.38), 0.34, 1),
            'ptfe': material('PTFE', (0.15, 0.42, 0.72), 0.38), 'metal': material('ClampMetal', (0.58, 0.61, 0.64), 0.30, 0.88),
            'rubber': material('RubberBulb', (0.62, 0.20, 0.14), 0.78)}
    colls = {}
    builds = (
        ('Beaker100', lambda c, m: beaker('Beaker100', SPEC['beaker100'], 20, c, m), 'beaker100'),
        ('Beaker250', lambda c, m: beaker('Beaker250', SPEC['beaker250'], 50, c, m), 'beaker250'),
        ('TestTube', tube, 'testTube'),
        ('Flask', flask, 'flask'),
        ('Cylinder', cylinder, 'cylinder'),
        ('Nail', nail, 'nail'),
        ('Burette', burette, 'burette'),
        ('Pipette', pipette, 'pipette'),
    )
    for name, build, file in builds:
        colls[name] = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(colls[name])
        build(colls[name], mats)
        export(colls[name], file)
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'blender/labware.blend'), compress=True)
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args[:1] == ['--png']:
        stills(args[1], colls)


main()
