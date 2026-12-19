import assert from 'node:assert/strict'
import { ripples, waveAt, splash, dropStretch, streamProfile } from '../src/dlab/ui/fxLiquid.js'

function assertFinite(val, label) {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${label}: expected finite number, got ${val}`)
    return
  }
  assert.ok(Array.isArray(val), `${label}: expected array`)
  for (const item of val) {
    for (const [k, v] of Object.entries(item)) {
      assert.ok(Number.isFinite(v), `${label}.${k}: expected finite number, got ${v}`)
    }
  }
}

const calm = { vis: { stir: 0 } }
const added = { vis: { lastInject: 1.0, stir: 0 }, lastSource: { u: 0.25, v: 1 } }
const stirred = { vis: { stir: 1.0 } }
const stream = { x: 200, y0: 120, y1: 40, rate: 10, color: [200, 220, 240, 0.5] }

// 1. ripples
{
  const r1 = ripples(added, 1.4, false)
  const r2 = ripples(added, 1.6, false)
  assert.equal(r1.length, 3)
  assert.ok(r1.every(ring => ring.u === 0.25 && ring.r > 0 && ring.alpha > 0 && ring.alpha <= 1))
  assert.ok(r2[0].r > r1[0].r && r2[0].alpha < r1[0].alpha, 'rings expand and fade')
  // Must NOT appear
  assert.deepEqual(ripples(calm, 1.0, false), [])
  assert.deepEqual(ripples(added, 2.2, false), [])
  assert.deepEqual(ripples(added, 0.5, false), [])
  assert.deepEqual(ripples(added, 1.4, true), [])
}

// 2. waveAt
{
  const wStir = waveAt(0, stirred, 1.0, false)
  const wAdd = waveAt(0, added, 1.0, false)
  assert.ok(Math.abs(wStir) > 0 && Math.abs(wStir) <= 1.4)
  assert.ok(Math.abs(wAdd) > 0 && Math.abs(wAdd) <= 1.4)
  const vigorous = { vis: { stir: 1.5, lastInject: 1.0 }, lastSource: { u: 0, v: 1 } }
  for (let i = -10; i <= 10; i += 1) {
    assert.ok(Math.abs(waveAt(i / 10, vigorous, 1.05, false)) <= 1.4)
  }
  // Must NOT appear
  assert.equal(waveAt(0, calm, 1.0, false), 0)
  assert.equal(waveAt(0, added, 2.2, false), 0)
  assert.equal(waveAt(-1, stirred, 1.0, false), 0)
  assert.equal(waveAt(1, stirred, 1.0, false), 0)
  assert.equal(waveAt(0, stirred, 1.0, true), 0)
  assert.equal(waveAt(0, added, 1.0, true), 0)
}

// 3. splash
{
  const sp = splash(added, 1.15, false)
  assert.ok(sp.length > 0)
  assert.ok(sp.every(d => d.dy > 0 && d.r > 0 && Number.isFinite(d.dx)))
  assert.ok(sp.some(d => d.dx < 0) && sp.some(d => d.dx > 0), 'crown spreads to both sides')
  // Must NOT appear
  assert.deepEqual(splash(added, 1.3, false), [])
  assert.deepEqual(splash({ vis: { lastInject: 1.0 }, lastSource: { u: 0, v: 0.9 } }, 1.1, false), [])
  assert.deepEqual(splash({ vis: { lastInject: 1.0 }, lastSource: { u: 0, v: 0.4 } }, 1.1, false), [])
  assert.deepEqual(splash(calm, 1.1, false), [])
  assert.deepEqual(splash(added, 1.15, true), [])
}

// 4. dropStretch
{
  const kSlow = dropStretch({ x: 100, y: 80, vy: -500 }, false)
  const kFast = dropStretch({ x: 100, y: 80, vy: -2000 }, false)
  const kMax = dropStretch({ x: 100, y: 80, vy: -20000 }, false)
  assert.ok(kSlow > 1 && kFast > kSlow && kFast <= 2.2 && kMax === 2.2)
  // Must NOT appear
  assert.equal(dropStretch({ x: 100, y: 80, vy: 0 }, false), 1)
  assert.equal(dropStretch({ x: 100, y: 80, vy: -2000 }, true), 1)
}

// 5. streamProfile
{
  const p1 = streamProfile(stream, 0.5, false)
  const p2 = streamProfile(stream, 0.6, false)
  assert.equal(p1.length, 12)
  assert.equal(p1[0].y, 120)
  assert.equal(p1[11].y, 40)
  for (let i = 1; i < p1.length; i += 1) {
    assert.ok(p1[i].y < p1[i - 1].y, 'descends from y0 to y1')
    assert.ok(p1[i].r < p1[i - 1].r, 'thins downward')
  }
  assert.ok(streamProfile({ ...stream, rate: 25 }, 0.5, false)[0].r > streamProfile({ ...stream, rate: 4 }, 0.5, false)[0].r)
  assert.ok(p1.some(pt => Math.abs(pt.dx) > 0), 'wobbles when animated')
  assert.notDeepEqual(p1, p2, 'wobble travels over time')
  // Must NOT move when still = true
  const s1 = streamProfile(stream, 0.5, true)
  const s2 = streamProfile(stream, 2.0, true)
  assert.deepEqual(s1, s2)
  assert.ok(s1.every(pt => pt.dx === 0))
  assert.ok(s1[11].r < s1[0].r)
}

// 6. Determinism
assert.deepEqual(ripples(added, 1.4, false), ripples(added, 1.4, false))
assert.equal(waveAt(0.3, stirred, 1.7, false), waveAt(0.3, stirred, 1.7, false))
assert.deepEqual(splash(added, 1.12, false), splash(added, 1.12, false))
assert.equal(dropStretch({ vy: -1234 }, false), dropStretch({ vy: -1234 }, false))
assert.deepEqual(streamProfile(stream, 0.75, false, 8), streamProfile(stream, 0.75, false, 8))

// 7. No NaN on degenerate input
const badC = [null, undefined, {}, { vis: { lastInject: NaN, stir: NaN }, lastSource: { u: NaN, v: Infinity } }, { vis: { lastInject: 1, stir: -5 }, lastSource: { u: 99, v: 2 } }]
for (const c of badC) {
  for (const t of [NaN, Infinity, -Infinity, -1, 1.1]) {
    assertFinite(ripples(c, t, false), 'ripples')
    assertFinite(splash(c, t, false), 'splash')
    for (const x of [NaN, Infinity, -2, -1, 0, 1, 2]) assertFinite(waveAt(x, c, t, false), 'waveAt')
  }
}
for (const d of [null, undefined, {}, { vy: NaN }, { vy: Infinity }, { vy: -Infinity }]) {
  const k = dropStretch(d, false)
  assertFinite(k, 'dropStretch')
  assert.ok(k >= 1 && k <= 2.2)
}
for (const s of [null, undefined, {}, { y0: NaN, y1: Infinity, rate: -5 }, { y0: 50, y1: 50, rate: 0 }]) {
  for (const n of [NaN, Infinity, -3, 0, 1, 5]) {
    assertFinite(streamProfile(s, NaN, false, n), 'streamProfile')
    assertFinite(streamProfile(s, 1, false, n), 'streamProfile')
  }
}

console.log('fxLiquid OK')
