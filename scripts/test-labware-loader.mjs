// Unit tests for labwareModels.js: all 6 models, suffix lookup, error/fallback paths, concurrency races and geometry disposal.
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { EQUIPMENT, halfWidthAt, innerHeight } from '../src/dlab/data/equipment.js'
import { createLabwareModels, nailPose, placeNail } from '../src/dlab/ui/labwareModels.js'

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function fakeLoader(handlers = {}) {
  const calls = []
  const pending = new Map()
  return {
    calls,
    pending,
    loadAsync(url) {
      calls.push(url)
      const name = url.split('/').pop().replace(/\.glb$/, '')
      if (handlers[name]) return handlers[name](url)
      const d = deferred()
      pending.set(name, d)
      return d.promise
    }
  }
}

function makeGltf(specs) {
  const scene = new THREE.Group()
  const geos = []
  const mats = []
  for (const spec of specs) {
    const { name, withColor = false, nullMat = false } = typeof spec === 'string' ? { name: spec } : spec
    const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1)
    if (withColor) {
      const n = geo.attributes.position.count
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4).fill(0.5), 4))
    }
    const gRec = { name, geo, disposed: 0 }
    geo.addEventListener('dispose', () => { gRec.disposed += 1 })
    const mat = nullMat ? null : new THREE.MeshStandardMaterial()
    const mRec = { name, mat, disposed: 0 }
    if (mat) mat.addEventListener('dispose', () => { mRec.disposed += 1 })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.name = name
    scene.add(mesh)
    geos.push(gRec)
    mats.push(mRec)
  }
  return { gltf: { scene }, geos, mats }
}

function makeNode(scene, { solid = false } = {}) {
  const body = new THREE.Group()
  const proxy = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial())
  body.add(proxy)
  body.userData.proxy = [proxy]
  if (solid) body.userData.base = [140, 145, 150]
  const node = new THREE.Group()
  node.add(body)
  node.userData.body = body
  scene.add(node)
  return { node, body, proxy }
}

function makeModels(loader, high = true) {
  const sharedMats = new Set()
  const mat = m => { m.userData.shared = true; sharedMats.add(m); return m }
  const noPick = () => {}
  const models = createLabwareModels(THREE, { high, mat, noPick, loader })
  return { models, sharedMats, noPick }
}

async function quiet(fn) {
  const orig = console.info
  const logs = []
  console.info = (...a) => logs.push(a.join(' '))
  try { return await fn(logs) }
  finally { console.info = orig }
}

// 1. All 6 models: URLs, suffix-based material & renderOrder, nail setup, non-dressed skip, single dispose on close.
{
  const fixtures = {
    beaker100: makeGltf(['Beaker100Glass', 'Beaker100Halo', 'Beaker100Marks']),
    beaker250: makeGltf(['Beaker250Glass', 'Beaker250Halo', 'Beaker250Marks']),
    testTube: makeGltf(['TubeGlass']),
    flask: makeGltf(['FlaskGlass', 'FlaskHalo', 'FlaskMarks']),
    cylinder: makeGltf(['CylinderGlass', 'CylinderHalo', 'CylinderMarks']),
    nail: makeGltf([{ name: 'Nail', withColor: true }])
  }
  const loader = fakeLoader(Object.fromEntries(Object.entries(fixtures).map(([k, f]) => [k, () => Promise.resolve(f.gltf)])))
  const { models, sharedMats, noPick } = makeModels(loader)
  const scene = new THREE.Scene()
  const dressed = {}
  let doneCount = 0

  for (const type of ['beaker100', 'beaker250', 'testTube', 'flask', 'cylinder']) {
    const n = makeNode(scene)
    await models.dress(n.node, { type }, () => { doneCount += 1 })
    dressed[type] = n
  }
  const nailNode = makeNode(scene, { solid: true })
  await models.dress(nailNode.node, { type: 'solid', reagent: 'fe' }, () => { doneCount += 1 })

  // Non-dressed types do not trigger loads or hide proxy.
  for (const o of [{ type: 'beaker100', stock: true }, { type: 'solid', reagent: 'zn' }, { type: 'dish' }]) {
    const n = makeNode(scene, { solid: o.type === 'solid' })
    await models.dress(n.node, o, () => { doneCount += 1 })
    assert.equal(n.proxy.visible, true)
    assert.equal(n.body.children.length, 1)
  }

  assert.equal(doneCount, 6)
  assert.equal(loader.calls.length, 6)
  for (const name of Object.keys(fixtures)) {
    assert.ok(loader.calls.some(u => u.endsWith(`/models/${name}.glb`)), `loaded URL for ${name}`)
  }

  // Suffix mapping (Glass=2, Halo=3, Marks=4) and shared glass materials across all 5 vessels.
  const b100Meshes = dressed.beaker100.body.children.slice(1)
  assert.equal(b100Meshes.length, 3)
  const [glassMat, haloMat, marksMat] = b100Meshes.map(m => m.material)
  assert.equal(sharedMats.size, 6) // glass, halo, ink, and the burette/pipette fittings (tap, clamp, bulb)
  assert.ok(sharedMats.has(glassMat) && sharedMats.has(haloMat) && sharedMats.has(marksMat))
  assert.notEqual(glassMat, haloMat)
  assert.notEqual(glassMat, marksMat)
  assert.notEqual(haloMat, marksMat)

  for (const [type, expected] of [
    ['beaker100', [[glassMat, 2], [haloMat, 3], [marksMat, 4]]],
    ['beaker250', [[glassMat, 2], [haloMat, 3], [marksMat, 4]]],
    ['testTube', [[glassMat, 2]]],
    ['flask', [[glassMat, 2], [haloMat, 3], [marksMat, 4]]],
    ['cylinder', [[glassMat, 2], [haloMat, 3], [marksMat, 4]]]
  ]) {
    const { body, proxy } = dressed[type]
    assert.equal(proxy.visible, false, `${type} proxy hidden`)
    const added = body.children.slice(1)
    assert.equal(added.length, expected.length, `${type} mesh count`)
    added.forEach((mesh, i) => {
      assert.equal(mesh.material, expected[i][0], `${type} part ${i} shared material`)
      assert.equal(mesh.renderOrder, expected[i][1], `${type} part ${i} renderOrder`)
      assert.equal(mesh.raycast, noPick, `${type} part ${i} noPick`)
      assert.equal(mesh.geometry.userData.shared, true, `${type} part ${i} shared geometry`)
    })
  }

  // Nail specifics: own pick mesh, through-pass at 1.2, aRank attribute, proxy raycast disabled.
  assert.equal(nailNode.proxy.visible, false)
  assert.equal(nailNode.proxy.raycast, noPick)
  assert.ok(nailNode.node.userData.nail instanceof THREE.Mesh)
  assert.ok(nailNode.node.userData.through instanceof THREE.Mesh)
  assert.equal(nailNode.node.userData.through.renderOrder, 1.2)
  assert.equal(nailNode.node.userData.through.raycast, noPick)
  assert.equal(fixtures.nail.geos[0].geo.attributes.aRank, fixtures.nail.geos[0].geo.attributes.color)

  // Placeholder GLTF materials were disposed immediately on load; geometries not disposed yet.
  for (const f of Object.values(fixtures)) {
    for (const m of f.mats) assert.equal(m.disposed, 1)
    for (const g of f.geos) assert.equal(g.disposed, 0)
  }

  // Disposing view disposes every loaded geometry exactly once (idempotent on second dispose).
  models.dispose()
  models.dispose()
  for (const f of Object.values(fixtures)) {
    for (const g of f.geos) assert.equal(g.disposed, 1, `${g.name} disposed once`)
  }
}

// 2. Unknown mesh names: never throw, procedural body stays visible, geometries still disposed on view close.
{
  const unknownSingle = makeGltf(['Beaker100Mystery'])
  const unknownMixed = makeGltf(['FlaskGlass', 'FlaskUnknownPart'])
  const loader = fakeLoader({
    beaker100: () => Promise.resolve(unknownSingle.gltf),
    flask: () => Promise.resolve(unknownMixed.gltf)
  })
  const { models } = makeModels(loader)
  const scene = new THREE.Scene()
  let doneCount = 0

  const n1 = makeNode(scene)
  const n2 = makeNode(scene)
  await models.dress(n1.node, { type: 'beaker100' }, () => { doneCount += 1 })
  await models.dress(n2.node, { type: 'flask' }, () => { doneCount += 1 })

  assert.equal(doneCount, 0)
  assert.equal(n1.proxy.visible, true)
  assert.equal(n1.body.children.length, 1)
  assert.equal(n2.proxy.visible, true)
  assert.equal(n2.body.children.length, 1)

  models.dispose()
  for (const g of [...unknownSingle.geos, ...unknownMixed.geos]) assert.equal(g.disposed, 1)
}

// 3. Missing file (rejected promise and synchronous throw) & corrupt files (parse error, bad shape, empty, null material).
await quiet(async () => {
  const nullMatFixture = makeGltf([{ name: 'TubeGlass', nullMat: true }])
  const loader = fakeLoader({
    beaker100: () => Promise.reject(new Error('404 Not Found')),
    beaker250: () => { throw new Error('sync load failure') },
    flask: () => Promise.reject(new Error('Unexpected token in GLB')),
    cylinder: () => Promise.resolve({}),
    nail: () => Promise.resolve({ scene: new THREE.Group() }),
    testTube: () => Promise.resolve(nullMatFixture.gltf)
  })
  const { models } = makeModels(loader)
  const scene = new THREE.Scene()
  let doneCount = 0

  for (const o of [
    { type: 'beaker100' },
    { type: 'beaker250' },
    { type: 'flask' },
    { type: 'cylinder' },
    { type: 'solid', reagent: 'fe' }
  ]) {
    const n = makeNode(scene, { solid: o.type === 'solid' })
    await models.dress(n.node, o, () => { doneCount += 1 })
    assert.equal(n.proxy.visible, true, `${o.type} keeps procedural body on error/corrupt`)
    assert.equal(n.body.children.length, 1)
  }
  assert.equal(doneCount, 0)

  const tube = makeNode(scene)
  await models.dress(tube.node, { type: 'testTube' }, () => { doneCount += 1 })
  assert.equal(doneCount, 1)
  assert.equal(tube.proxy.visible, false)
  assert.equal(tube.body.children.length, 2)

  models.dispose()
  assert.equal(nullMatFixture.geos[0].disposed, 1)
})

// 4. Slow file: procedural body stays visible while pending, then swaps cleanly when resolved.
{
  const loader = fakeLoader()
  const { models } = makeModels(loader)
  const scene = new THREE.Scene()
  const n = makeNode(scene)
  let doneCount = 0

  const p = models.dress(n.node, { type: 'flask' }, () => { doneCount += 1 })
  assert.equal(n.proxy.visible, true)
  assert.equal(n.body.children.length, 1)
  assert.equal(doneCount, 0)

  const fix = makeGltf(['FlaskGlass', 'FlaskHalo', 'FlaskMarks'])
  loader.pending.get('flask').resolve(fix.gltf)
  await p

  assert.equal(n.proxy.visible, false)
  assert.equal(n.body.children.length, 4)
  assert.equal(doneCount, 1)

  models.dispose()
  for (const g of fix.geos) assert.equal(g.disposed, 1)
}

// 5. Object removed while loading: does not dress detached node, geometry disposed on view close.
{
  const loader = fakeLoader()
  const { models } = makeModels(loader)
  const scene = new THREE.Scene()
  const n = makeNode(scene)
  let doneCount = 0

  const p = models.dress(n.node, { type: 'cylinder' }, () => { doneCount += 1 })
  scene.remove(n.node)
  assert.equal(n.node.parent, null)

  const fix = makeGltf(['CylinderGlass', 'CylinderHalo', 'CylinderMarks'])
  loader.pending.get('cylinder').resolve(fix.gltf)
  await p

  assert.equal(n.proxy.visible, true)
  assert.equal(n.body.children.length, 1)
  assert.equal(doneCount, 0)
  for (const g of fix.geos) assert.equal(g.disposed, 0)

  models.dispose()
  for (const g of fix.geos) assert.equal(g.disposed, 1)
}

// 6. View disposed while loads are still pending: late geometries are disposed exactly once, no meshes added.
{
  const loader = fakeLoader()
  const { models } = makeModels(loader)
  const scene = new THREE.Scene()
  const b = makeNode(scene)
  const nail = makeNode(scene, { solid: true })
  let doneCount = 0

  const p1 = models.dress(b.node, { type: 'beaker100' }, () => { doneCount += 1 })
  const p2 = models.dress(nail.node, { type: 'solid', reagent: 'fe' }, () => { doneCount += 1 })
  assert.equal(loader.calls.length, 2)

  models.dispose()

  const bFix = makeGltf(['Beaker100Glass', 'Beaker100Halo', 'Beaker100Marks'])
  const nFix = makeGltf([{ name: 'Nail', withColor: true }])
  for (const g of [...bFix.geos, ...nFix.geos]) assert.equal(g.disposed, 0)

  loader.pending.get('beaker100').resolve(bFix.gltf)
  loader.pending.get('nail').resolve(nFix.gltf)
  await Promise.all([p1, p2])
  await Promise.resolve()

  assert.equal(doneCount, 0)
  assert.equal(b.proxy.visible, true)
  assert.equal(b.body.children.length, 1)
  assert.equal(nail.proxy.visible, true)
  assert.equal(nail.body.children.length, 1)
  for (const g of [...bFix.geos, ...nFix.geos]) {
    assert.equal(g.disposed, 1, `late geometry ${g.name} disposed exactly once`)
  }
  for (const m of [...bFix.mats, ...nFix.mats]) assert.equal(m.disposed, 1)

  // Calling dress() after dispose does not trigger new loads or reject.
  const lateNode = makeNode(scene)
  await models.dress(lateNode.node, { type: 'flask' }, () => { doneCount += 1 })
  assert.equal(loader.calls.length, 2)
  assert.equal(doneCount, 0)
}

// 7. Same model on many objects: one download, one shared geometry, shared glass materials.
{
  const loader = fakeLoader()
  const { models } = makeModels(loader)
  const scene = new THREE.Scene()
  const nodes = Array.from({ length: 6 }, () => makeNode(scene))
  let doneCount = 0

  const ps = nodes.map(n => models.dress(n.node, { type: 'beaker100' }, () => { doneCount += 1 }))
  assert.equal(loader.calls.length, 1, '6 concurrent beakers trigger 1 download')

  const fix = makeGltf(['Beaker100Glass', 'Beaker100Halo', 'Beaker100Marks'])
  loader.pending.get('beaker100').resolve(fix.gltf)
  await Promise.all(ps)

  // A 7th beaker after load completion still reuses the cached load.
  const extra = makeNode(scene)
  await models.dress(extra.node, { type: 'beaker100' }, () => { doneCount += 1 })
  assert.equal(loader.calls.length, 1, '7th beaker reuses cached load')
  assert.equal(doneCount, 7)

  const ref = nodes[0].body.children.slice(1)
  assert.equal(ref.length, 3)
  for (const n of [...nodes, extra]) {
    assert.equal(n.proxy.visible, false)
    const parts = n.body.children.slice(1)
    assert.equal(parts.length, 3)
    parts.forEach((mesh, i) => {
      assert.equal(mesh.geometry, ref[i].geometry, 'shared geometry across all copies')
      assert.equal(mesh.material, ref[i].material, 'shared material across all copies')
      assert.equal(mesh.geometry.userData.shared, true)
      assert.equal(mesh.material.userData.shared, true)
    })
  }

  models.dispose()
  for (const g of fix.geos) assert.equal(g.disposed, 1)
}

// 8. dress() called twice for one node (concurrently and sequentially): no double meshes, done called once.
{
  const loader = fakeLoader()
  const { models } = makeModels(loader)
  const scene = new THREE.Scene()
  const b = makeNode(scene)
  const nail = makeNode(scene, { solid: true })
  let bDone = 0
  let nDone = 0

  const bp1 = models.dress(b.node, { type: 'beaker100' }, () => { bDone += 1 })
  const bp2 = models.dress(b.node, { type: 'beaker100' }, () => { bDone += 1 })
  const np1 = models.dress(nail.node, { type: 'solid', reagent: 'fe' }, () => { nDone += 1 })
  const np2 = models.dress(nail.node, { type: 'solid', reagent: 'fe' }, () => { nDone += 1 })

  const bFix = makeGltf(['Beaker100Glass', 'Beaker100Halo', 'Beaker100Marks'])
  const nFix = makeGltf([{ name: 'Nail', withColor: true }])
  loader.pending.get('beaker100').resolve(bFix.gltf)
  loader.pending.get('nail').resolve(nFix.gltf)
  await Promise.all([bp1, bp2, np1, np2])

  // Third sequential call after already dressed.
  await models.dress(b.node, { type: 'beaker100' }, () => { bDone += 1 })
  await models.dress(nail.node, { type: 'solid', reagent: 'fe' }, () => { nDone += 1 })

  assert.equal(b.body.children.length, 4, 'beaker dressed once (1 proxy + 3 parts)')
  assert.equal(bDone, 1)
  assert.equal(nail.body.children.length, 2, 'nail dressed once (1 proxy + 1 nail)')
  assert.equal(nDone, 1)

  models.dispose()
  for (const g of [...bFix.geos, ...nFix.geos]) assert.equal(g.disposed, 1)
}

// 9. Never let dress() reject (bad inputs, omitted done, throwing done).
await quiet(async () => {
  const fix = makeGltf(['TubeGlass'])
  const loader = fakeLoader({ testTube: () => Promise.resolve(fix.gltf) })
  const { models } = makeModels(loader)
  const scene = new THREE.Scene()

  await models.dress(null, null)
  await models.dress(makeNode(scene).node, null)
  await models.dress(makeNode(scene).node, { type: 'testTube' }) // done omitted
  const n = makeNode(scene)
  await models.dress(n.node, { type: 'testTube' }, () => { throw new Error('callback boom') })
  assert.equal(n.proxy.visible, false)

  models.dispose()
  assert.equal(fix.geos[0].disposed, 1)
})

// 10. Exception half-way through dress() leaves procedural proxy visible, pickable, and leaks no material.
await quiet(async () => {
  const nailFix = makeGltf([{ name: 'Nail', withColor: true }])
  const multiNailFix = makeGltf([{ name: 'NailA', withColor: true }, { name: 'NailB', withColor: true }])
  const { models, noPick } = makeModels(fakeLoader({ nail: () => Promise.resolve(nailFix.gltf) }))
  const scene = new THREE.Scene()
  let doneCount = 0

  // Missing body.userData.base throws inside ironMaterial(): proxy stays visible & pickable.
  const badNail = makeNode(scene, { solid: false })
  const origRaycast = badNail.proxy.raycast
  await models.dress(badNail.node, { type: 'solid', reagent: 'fe' }, () => { doneCount += 1 })
  assert.equal(badNail.proxy.visible, true)
  assert.equal(badNail.proxy.raycast, origRaycast)
  assert.notEqual(badNail.proxy.raycast, noPick)
  assert.equal(badNail.body.children.length, 1)
  assert.ok(!badNail.node.userData.dressed)
  assert.ok(!badNail.node.userData.nail)
  assert.equal(doneCount, 0)

  // Exception on 2nd mesh of a multi-part vessel leaves proxy visible and body clean.
  let meshCalls = 0
  const FlakyMeshTHREE = {
    ...THREE,
    Mesh: class extends THREE.Mesh {
      constructor(g, m) {
        meshCalls += 1
        if (meshCalls === 2) throw new Error('second vessel mesh boom')
        super(g, m)
      }
    }
  }
  const flakyVesselModels = createLabwareModels(FlakyMeshTHREE, { high: true, mat: m => m, noPick, loader: fakeLoader({ beaker100: () => Promise.resolve(makeGltf(['Beaker100Glass', 'Beaker100Halo', 'Beaker100Marks']).gltf) }) })
  const b2 = makeNode(scene)
  await flakyVesselModels.dress(b2.node, { type: 'beaker100' }, () => { doneCount += 1 })
  assert.equal(b2.proxy.visible, true)
  assert.equal(b2.body.children.length, 1)
  assert.ok(!b2.node.userData.dressed)
  assert.equal(doneCount, 0)
  flakyVesselModels.dispose()

  // Multi-mesh nail GLB is rejected cleanly without hiding proxy.
  const multiModels = makeModels(fakeLoader({ nail: () => Promise.resolve(multiNailFix.gltf) })).models
  const mn = makeNode(scene, { solid: true })
  await multiModels.dress(mn.node, { type: 'solid', reagent: 'fe' }, () => { doneCount += 1 })
  assert.equal(mn.proxy.visible, true)
  assert.equal(mn.body.children.length, 1)
  assert.equal(doneCount, 0)
  multiModels.dispose()
  models.dispose()
})

// 11. Glass Fresnel shader clamps dot product before squaring (no negative-base pow() NaN on mobile WebGL2).
{
  const { sharedMats } = makeModels(fakeLoader())
  const glassMat = [...sharedMats].find(m => m.customProgramCacheKey() === 'dlab-blender-glass')
  assert.ok(glassMat, 'glass material found')
  const sh = { fragmentShader: '#include <opaque_fragment>' }
  glassMat.onBeforeCompile(sh)
  assert.ok(!sh.fragmentShader.includes('pow('), 'glass Fresnel avoids pow()')
  assert.ok(sh.fragmentShader.includes('max( 0.0,'), 'glass Fresnel clamps >= 0')
}

console.log('Labware loader: 6 models, suffixes, unknown names, missing/corrupt, races, dedup and disposal OK')
