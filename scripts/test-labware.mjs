// Blender labware: the exported meshes must agree with the engine's numbers (equipment.js, coatCoverage, iron density).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { levelForVolume, halfWidthAt, innerHeight, EQUIPMENT } from '../src/dlab/data/equipment.js'
import { nailPose } from '../src/dlab/ui/labwareModels.js'

const S = 0.01
async function load(name) {
  const buf = readFileSync(new URL(`../src/dlab/models/${name}.glb`, import.meta.url))
  assert.ok(buf.length > 4096 && buf.length < 150_000, `${name}.glb: ${buf.length} bytes (inlined below 4 kB → blocked by CSP; budget 150 kB)`)
  const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), '')
  assert.ok(!gltf.parser.json.images, `${name}.glb has no embedded image (blob: fetch is blocked by CSP)`)
  const parts = {}
  gltf.scene.traverse(n => { if (n.isMesh) parts[n.name] = n.geometry })
  return parts
}
const points = g => Array.from({ length: g.attributes.position.count }, (_, i) => [0, 1, 2].map(k => g.attributes.position.array[i * 3 + k] / S))

// Each vessel: the parts exist, every mark sits at the level the engine gives for that volume, the marks lie on the
// glass, the cavity follows halfWidthAt (so the liquid never pokes through) and the glass is a closed mesh.
const VESSELS = {
  beaker100: { prefix: 'Beaker100', marks: Array.from({ length: 16 }, (_, i) => 5 * (i + 1)) },
  beaker250: { prefix: 'Beaker250', marks: Array.from({ length: 20 }, (_, i) => 10 * (i + 1)) },
  flask: { prefix: 'Flask', marks: [25, 50, 75] },
  cylinder: { prefix: 'Cylinder', marks: Array.from({ length: 49 }, (_, i) => i + 1) },
  testTube: { prefix: 'Tube', marks: [] }
}
for (const [type, { prefix, marks }] of Object.entries(VESSELS)) {
  const parts = await load(type)
  assert.deepEqual(Object.keys(parts).sort(), (marks.length ? ['Glass', 'Halo', 'Marks'] : ['Glass']).map(k => prefix + k), `${type} parts`)
  const def = EQUIPMENT[type]
  const H = innerHeight(def)
  const glass = points(parts[`${prefix}Glass`])
  const size = glass.reduce((m, p) => [Math.max(m[0], Math.abs(p[0])), Math.max(m[1], p[1]), Math.min(m[2], p[1])], [0, 0, 9])
  assert.ok(size[2] > -0.01 && size[2] < 1, `${type} stands on the bench (lowest ${size[2].toFixed(2)} mm)`)
  assert.ok(size[1] > H + 2 && size[1] < def.h + 2, `${type} height ${size[1].toFixed(1)} mm for ${def.h} mm`)
  assert.ok(size[0] <= (type === 'cylinder' ? def.w * 1.05 : def.w / 2 + 8), // the cylinder's foot: no wider than the procedural one, which takes the clicks
    `${type} half-width ${size[0].toFixed(1)} mm`)
  // Cast a horizontal ray outwards from the axis: first hit = inner wall, second = outer wall.
  const mesh = new THREE.Mesh(parts[`${prefix}Glass`], new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
  const wall = (y, angle) => new THREE.Raycaster(new THREE.Vector3(0, y * S, 0), new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle))).intersectObject(mesh).map(h => h.distance / S)
  for (let k = 1; k < 20; k += 1) {
    const y = H * k / 20
    if (type === 'testTube' && y < 8) continue
    const hits = wall(y + 2, 0.3)
    const slack = type === 'flask' ? 0.75 : 0.35 // the flask shoulder is a fillet
    assert.ok(Math.abs(hits[0] - halfWidthAt(def, y)) < slack, `${type}: cavity ${hits[0]?.toFixed(2)} mm at ${y.toFixed(0)} mm, engine ${halfWidthAt(def, y).toFixed(2)}`)
    assert.ok(hits[1] - hits[0] > 0.7 && hits[1] - hits[0] < 2.5, `${type}: wall ${(hits[1] - hits[0]).toFixed(2)} mm at ${y.toFixed(0)} mm`)
  }
  const edges = new Map() // closed: each undirected edge (by position) is used exactly twice
  const key = i => glass[i].map(v => Math.round(v * 500)).join(',')
  const index = parts[`${prefix}Glass`].index.array
  for (let i = 0; i < index.length; i += 3) {
    const t = [key(index[i]), key(index[i + 1]), key(index[i + 2])]
    if (new Set(t).size < 3) continue
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const e = [t[a], t[b]].sort().join('|'); edges.set(e, (edges.get(e) || 0) + 1) }
  }
  const open = [...edges.values()].filter(n => n % 2).length
  assert.equal(open, 0, `${type}: ${open} open edges`)
  if (!marks.length) continue
  const ink = points(parts[`${prefix}Marks`])
  for (const p of ink) {
    const hits = wall(p[1], Math.atan2(p[0], p[2]))
    const lift = Math.hypot(p[0], p[2]) - hits[hits.length - 1]
    assert.ok(lift > 0 && lift < 0.7, `${type}: ink ${lift.toFixed(2)} mm off the glass at ${p[1].toFixed(1)} mm`)
  }
  // Ticks start at the left edge of the scale: there the ink must bracket each engine level and nothing else.
  const arc = ink.map(p => Math.atan2(p[0], p[2]) * Math.hypot(p[0], p[2])) // along the glass: the flask narrows upwards
  const first = Math.min(...arc)
  const ys = ink.filter((_, i) => arc[i] < first + 0.3).map(p => p[1])
  for (const mL of marks) {
    const y = levelForVolume(type, mL) + 2
    const near = ys.filter(v => Math.abs(v - y) < 0.6)
    assert.ok(near.length >= 2 && Math.abs((Math.min(...near) + Math.max(...near)) / 2 - y) < 0.1, `${type}: mark ${mL} mL at ${y.toFixed(2)} mm`)
  }
  for (const v of ys) assert.ok(marks.some(mL => Math.abs(levelForVolume(type, mL) + 2 - v) < 0.6), `${type}: stray tick at ${v.toFixed(1)} mm`)
}
// Nail: covering rank < f paints the fraction f of its surface (what coatCoverage means).
const { Nail } = await load('nail')
const P = points(Nail)
const rank = P.map((_, i) => Nail.attributes.color.getX(i))
const idx = Nail.index.array
let total = 0
const tri = []
for (let i = 0; i < idx.length; i += 3) {
  const [a, b, c] = [P[idx[i]], P[idx[i + 1]], P[idx[i + 2]]]
  const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k])
  const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2
  total += area
  for (let m = 0; m < 4; m += 1) for (let n = 0; n < 4 - m; n += 1) { // sampled as the GPU interpolates it
    const [s1, s2] = [(m + 1 / 3) / 4, (n + 1 / 3) / 4]
    tri.push([area / 10, rank[idx[i]] * (1 - s1 - s2) + rank[idx[i + 1]] * s1 + rank[idx[i + 2]] * s2])
  }
}
for (const f of [0.1, 0.25, 0.5, 0.75, 0.9]) {
  const painted = tri.reduce((s, [a, k]) => s + (k < f ? a : 0), 0) / total
  assert.ok(Math.abs(painted - f) < 0.04, `coverage ${f} paints ${painted.toFixed(3)}`)
}
// The nail is drawn 1.55× long so it can be seen, which in a 25 mm radius beaker allows ≈0.38 rad of lean.
// Pose: stays inside the vessel, stands in a tube, hangs from the tongs, lies on the bench.
const nail = extra => ({ massG: 2, lx: 0, ly: 0, ...extra })
for (const type of ['beaker100', 'beaker250', 'testTube', 'flask', 'cylinder', 'dish', 'evaporating']) {
  const def = EQUIPMENT[type]
  for (const massG of [0.1, 2, 5]) for (const ly of [0, 15]) for (const at of [-0.7, -0.3, 0, 0.3, 0.7]) {
    const reach = Math.max(0, halfWidthAt(def, ly) - Math.cbrt(3 * massG / 7.874 / (4 * Math.PI)) * 10) // the engine's own limit for lx
    const lx = at * reach
    const pose = nailPose({ massG, lx, ly }, { type })
    const { length, lean } = pose
    const y = Math.min(innerHeight(def), ly + length * Math.cos(lean))
    const x = Math.abs(pose.lx + length * Math.sin(lean))
    if (lean) assert.ok(x < halfWidthAt(def, y), `${type} ${massG} g at (${lx.toFixed(1)}, ${ly}): nail head ${x.toFixed(1)} mm, wall ${halfWidthAt(def, y).toFixed(1)} mm`)
  }
}
assert.ok(nailPose(nail(), { type: 'beaker100' }).lean > 0.3 && nailPose(nail(), { type: 'testTube' }).lean < 0.2)
assert.equal(nailPose(nail({ holder: 'x' })).lean, 0)
assert.ok(nailPose(nail()).lean > 1.4)
console.log('Labware models: marks, cavities, copper coverage and nail pose OK')
