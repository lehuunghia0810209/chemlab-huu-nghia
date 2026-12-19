// Pure precipitate and gas visual helpers shared by the 2D canvas and Three.js renderers.
// Read-only view math on simulation state (time is state.t in seconds): no DOM, no Three.js,
// no Math.random, no timers, no module state, and never invents chemistry absent from contents.

const GROW_S = 1.2
const FADE_S = 1.2
const EPS = 1e-9
const MIN_PPT_MOL = 1e-7
const SETTLED_SCALE_MOL = 0.002

const num = (x, fallback = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : fallback)
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x)

function validParts(c) {
  const raw = c?.vis?.parts
  if (!Array.isArray(raw) || !raw.length) return []
  return raw.filter(p => p && typeof p === 'object')
}

function settledShare(parts, key) {
  const byKey = parts.filter(p => p.key === key)
  if (!byKey.length) return 0 // no grains of its own yet: all of it is still in suspension
  const list = byKey
  let n = 0
  for (const p of list) if (p.settled) n += 1
  return n / list.length
}

// Appearance of a single precipitate grain: growth from birth time p.t and gentle swirl while suspended.
export function particleLook(p, t, stir = 0, still = false) {
  if (!p || typeof p !== 'object') return { scale: 1, dx: 0, dy: 0 }
  const time = num(t, 0)
  const hasBirth = typeof p.t === 'number' && Number.isFinite(p.t)
  let scale = 1
  if (!still && hasBirth && typeof t === 'number' && Number.isFinite(t)) {
    const age = time - p.t
    if (age <= 0) scale = 0
    else if (age >= GROW_S - EPS) scale = 1
    else {
      const u = age / GROW_S
      scale = u * (2 - u)
    }
  }
  if (still || p.settled) return { scale, dx: 0, dy: 0 }
  const stirClamped = clamp(num(stir, 0), 0, 2)
  const phase = typeof p.seed === 'number' && Number.isFinite(p.seed)
    ? p.seed * Math.PI * 2
    : num(p.s, 1) * 19.37 + num(p.t, 0) * 7.13 + num(p.u, 0) * 3.1
  const a = time * 2.2 + phase
  const b = time * 3.7 + phase * 1.618
  const amp = 0.5 + 2.0 * stirClamped
  return {
    scale,
    dx: amp * (0.85 * Math.cos(a) + 0.15 * Math.cos(b)),
    dy: amp * (0.65 * Math.sin(a) + 0.15 * Math.sin(b))
  }
}

// Dissolving precipitate ghost: fades and shrinks over 1.2 s after g.gone, null afterwards or under reduced motion.
export function ghostLook(g, t, still = false) {
  if (still || !g || typeof g !== 'object') return null
  if (typeof g.gone !== 'number' || !Number.isFinite(g.gone)) return null
  if (typeof t !== 'number' || !Number.isFinite(t)) return null
  const age = t - g.gone
  if (age < 0 || age >= FADE_S - EPS) return null
  const rem = clamp(1 - age / FADE_S, 0, 1)
  return { alpha: rem * rem, scale: rem }
}

// Cloudiness layers from suspended precipitate mol per litre (same formula as the 2D renderer).
export function hazeLayers(c, litres) {
  const ppt = c?.contents?.precipitates
  if (!ppt || typeof ppt !== 'object') return []
  if (typeof litres !== 'number' || !Number.isFinite(litres) || litres <= 0) return []
  const parts = validParts(c)
  if (!parts.length) return []
  const L = Math.max(1e-3, litres)
  const layers = []
  for (const [key, mol] of Object.entries(ppt)) {
    if (typeof mol !== 'number' || !Number.isFinite(mol) || mol <= MIN_PPT_MOL) continue
    const free = 1 - settledShare(parts, key)
    const alpha = Math.min(0.6, Math.sqrt(mol * free / L) * 1.6)
    if (alpha > 0.02) layers.push({ key, alpha })
  }
  return layers
}

// Settled precipitate bed at the bottom of a vessel: grows smoothly with settled moles, capped at 20 % of height.
export function settledLayer(c, innerHeightMm) {
  const ppt = c?.contents?.precipitates
  if (!ppt || typeof ppt !== 'object') return null
  if (typeof innerHeightMm !== 'number' || !Number.isFinite(innerHeightMm) || innerHeightMm <= 0) return null
  const parts = validParts(c)
  if (!parts.length) return null
  let totalSettledMol = 0
  let bestKey = null
  let bestMol = 0
  for (const [key, mol] of Object.entries(ppt)) {
    if (typeof mol !== 'number' || !Number.isFinite(mol) || mol <= MIN_PPT_MOL) continue
    const settledMol = mol * settledShare(parts, key)
    if (settledMol <= 0) continue
    totalSettledMol += settledMol
    if (settledMol > bestMol) {
      bestMol = settledMol
      bestKey = key
    }
  }
  if (!bestKey || !(totalSettledMol > 0)) return null
  const maxH = innerHeightMm * 0.2
  const height = Math.min(maxH, maxH * (1 - Math.exp(-totalSettledMol / SETTLED_SCALE_MOL)))
  return height > 0 ? { key: bestKey, height } : null
}

// Gas bubble visual adjustments: lateral wobble, mild expansion near the top, and surface pop above v = 0.9.
export function bubbleLook(b, t, still = false) {
  if (!b || typeof b !== 'object') return { dx: 0, scale: 1, pop: null }
  const v = clamp(num(b.v, 0), 0, 1)
  const r = Math.max(0, num(b.r, 1))
  const u = clamp(num(b.u, 0), -1, 1)
  const time = num(t, 0)
  const phase = r * 7.3 + u * 2.1
  const dx = still ? 0 : (0.6 + Math.min(2, r) * 0.35) * Math.sin(time * 6 + phase)
  const scale = 1 + 0.25 * v
  let pop = null
  if (!still && v > 0.9) {
    const p = clamp((v - 0.9) / 0.1, 0, 1)
    pop = { r: 1 + p * 0.9, alpha: clamp(1 - p, 0, 1) }
  }
  return { dx, scale, pop }
}
