// Unit tests for pure precipitate and gas visual helpers (fxParticles.js).
import assert from 'node:assert/strict'
import { particleLook, ghostLook, hazeLayers, settledLayer, bubbleLook } from '../src/dlab/ui/fxParticles.js'

const finite = (...xs) => xs.every(x => typeof x === 'number' && Number.isFinite(x))

// 1. particleLook: growth + swirl when suspended, none when settled or still, no NaN on degenerate input.
{
  const p = { key: 'AgCl', u: 0.2, v: 0.5, settled: false, s: 1, t: 10, seed: 0.3 }
  const calm = particleLook(p, 10.3, 0, false)
  const stirred = particleLook(p, 10.3, 1, false)
  const grown = particleLook(p, 11.2, 0, false)
  assert.ok(calm.scale > 0 && calm.scale < 1, 'newborn particle grows over 1.2 s')
  assert.equal(grown.scale, 1, 'particle reaches full scale at 1.2 s')
  assert.ok(Math.hypot(calm.dx, calm.dy) > 0, 'suspended particle swirls')
  assert.ok(Math.hypot(stirred.dx, stirred.dy) > Math.hypot(calm.dx, calm.dy), 'stirring enlarges swirl')

  const settled = particleLook({ ...p, settled: true, t: undefined }, 10.3, 1, false)
  assert.deepEqual(settled, { scale: 1, dx: 0, dy: 0 }, 'settled / old-save particle has scale 1 and no swirl')
  const still = particleLook(p, 10.3, 1, true)
  assert.deepEqual(still, { scale: 1, dx: 0, dy: 0 }, 'reduced motion disables growth and swirl')

  const deg = particleLook({ u: NaN, v: Infinity, s: -Infinity, t: NaN, seed: NaN }, NaN, -5, false)
  const nul = particleLook(null, NaN, NaN, false)
  assert.ok(finite(deg.scale, deg.dx, deg.dy, nul.scale, nul.dx, nul.dy), 'degenerate particleLook produces no NaN')
}

// 2. ghostLook: fades and shrinks over 1.2 s after g.gone, null afterwards or when still, no NaN.
{
  const g = { key: 'AgCl', u: 0, v: 0.4, s: 1, gone: 5 }
  const a = ghostLook(g, 5.4, false)
  const b = ghostLook(g, 5.8, false)
  assert.ok(a && b && a.alpha > b.alpha && b.alpha > 0, 'ghost fades over 1.2 s')
  assert.ok(a.scale > b.scale && b.scale > 0, 'ghost shrinks over 1.2 s')

  assert.equal(ghostLook(g, 6.2, false), null, 'ghost disappears after 1.2 s')
  assert.equal(ghostLook(g, 5.4, true), null, 'reduced motion hides ghost')

  assert.equal(ghostLook(null, NaN, false), null, 'null ghost returns null')
  assert.equal(ghostLook({ gone: 5 }, 4, false), null, 'time before gone returns null')
  assert.equal(ghostLook({ gone: NaN }, 5.4, false), null, 'NaN gone returns null')
}

// 3. hazeLayers: cloudiness from suspended precipitate mol/L, none without precipitate or when all settled.
{
  const c = {
    contents: { precipitates: { AgCl: 0.002 } },
    vis: { parts: [{ key: 'AgCl', settled: false }, { key: 'AgCl', settled: true }] }
  }
  const layers = hazeLayers(c, 0.05)
  assert.equal(layers.length, 1)
  assert.equal(layers[0].key, 'AgCl')
  assert.ok(layers[0].alpha > 0.02 && layers[0].alpha <= 0.6, 'suspended precipitate creates haze in 0..0.6')

  const noChem = { contents: { precipitates: {} }, vis: { parts: [{ key: 'AgCl', settled: false }] } }
  assert.deepEqual(hazeLayers(noChem, 0.05), [], 'no haze without precipitate in contents')
  const allSettled = { contents: { precipitates: { AgCl: 0.002 } }, vis: { parts: [{ key: 'AgCl', settled: true }] } }
  assert.deepEqual(hazeLayers(allSettled, 0.05), [], 'no haze once all grains settled')

  assert.deepEqual(hazeLayers(null, NaN), [], 'degenerate null vessel returns empty')
  assert.deepEqual(hazeLayers({ contents: { precipitates: { AgCl: NaN } }, vis: { parts: [null] } }, 0), [], 'degenerate NaN mol / 0 L returns empty')
}

// 4. settledLayer: smooth height up to 20 % of innerHeightMm, null without precipitate or settled grains.
{
  const mk = (mol, settled) => ({
    contents: { precipitates: mol > 0 ? { BaSO4: mol } : {} },
    vis: { parts: [{ key: 'BaSO4', settled }] }
  })
  const low = settledLayer(mk(0.001, true), 80)
  const high = settledLayer(mk(0.004, true), 80)
  const huge = settledLayer(mk(10, true), 80)
  assert.ok(low && low.key === 'BaSO4' && low.height > 0 && low.height < high.height, 'settled layer grows smoothly with mol')
  assert.ok(huge && huge.height <= 80 * 0.2, 'settled layer never exceeds 20 % of vessel height')

  assert.equal(settledLayer(mk(0, true), 80), null, 'no settled layer without precipitate in contents')
  assert.equal(settledLayer(mk(0.002, false), 80), null, 'no settled layer when no grains have settled')

  assert.equal(settledLayer(null, NaN), null, 'degenerate null vessel returns null')
  assert.equal(settledLayer(mk(0.002, true), 0), null, 'zero vessel height returns null')
  assert.equal(settledLayer({ contents: { precipitates: { BaSO4: NaN } }, vis: { parts: [null] } }, 80), null, 'NaN mol returns null')
}

// 5. bubbleLook: wobble, top expansion, pop only for v > 0.9, disabled by still, no NaN.
{
  const low = bubbleLook({ gas: 'H2', u: 0.2, v: 0.1, r: 1.2 }, 1.3, false)
  const top = bubbleLook({ gas: 'H2', u: 0.2, v: 0.95, r: 1.2 }, 1.3, false)
  assert.ok(Math.abs(top.dx) > 0, 'rising bubble wobbles')
  assert.ok(top.scale > low.scale, 'bubble scales slightly larger near the top')
  assert.ok(top.pop && top.pop.r > 1 && top.pop.alpha > 0 && top.pop.alpha <= 1, 'bubble pops for v > 0.9')

  assert.equal(low.pop, null, 'no pop below v = 0.9')
  assert.equal(bubbleLook({ gas: 'H2', u: 0.2, v: 0.9, r: 1.2 }, 1.3, false).pop, null, 'no pop at v = 0.9')
  const still = bubbleLook({ gas: 'H2', u: 0.2, v: 0.95, r: 1.2 }, 1.3, true)
  assert.equal(still.dx, 0, 'reduced motion disables wobble')
  assert.equal(still.pop, null, 'reduced motion disables pop')

  const deg = bubbleLook({ u: NaN, v: Infinity, r: -Infinity }, NaN, false)
  const nul = bubbleLook(null, NaN, false)
  assert.ok(finite(deg.dx, deg.scale, nul.dx, nul.scale), 'degenerate bubbleLook produces no NaN')
  const over = bubbleLook({ gas: 'CO2', u: 0, v: 1.5, r: 1 }, 2, false)
  assert.ok(finite(over.dx, over.scale, over.pop.r, over.pop.alpha), 'clamped v > 1 pop produces no NaN')
}

console.log('fxParticles: all checks OK')
