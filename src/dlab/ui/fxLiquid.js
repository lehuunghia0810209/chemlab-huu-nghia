// Pure liquid-effect geometry shared by the 2D canvas and Three.js renderers.
// No DOM, no Three.js, no Math.random, no timers, no mutable module state:
// every output is a pure function of the simulation state and simulation time `t` (s).

const EPS = 1e-9
const RIPPLE_DURATION = 1.2
const RING_DELAYS = Object.freeze([0, 0.15, 0.3])
const RING_LIFE = 0.9
const SPLASH_DURATION = 0.3

const CROWN = Object.freeze([
  Object.freeze({ dir: -1, spread: 7.5, peak: 5.2, r0: 0.9 }),
  Object.freeze({ dir: -0.48, spread: 4.5, peak: 7.4, r0: 1.1 }),
  Object.freeze({ dir: 0, spread: 0, peak: 8.4, r0: 1.0 }),
  Object.freeze({ dir: 0.48, spread: 4.5, peak: 7.4, r0: 1.1 }),
  Object.freeze({ dir: 1, spread: 7.5, peak: 5.2, r0: 0.9 })
])

const num = (v, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const clamp = (v, lo, hi, fallback = lo) => Math.max(lo, Math.min(hi, num(v, fallback)))
const cleanZero = v => (v === 0 ? 0 : v)

function sinceInject(c, t) {
  const last = c?.vis?.lastInject
  if (typeof last !== 'number' || !Number.isFinite(last)) return Infinity
  if (typeof t !== 'number' || !Number.isFinite(t)) return Infinity
  return t - last
}

// Up to 3 expanding rings at the entry point, gone 1.2 s after lastInject.
export function ripples(c, t, still = false) {
  if (still) return []
  const since = sinceInject(c, t)
  if (since < -EPS || since >= RIPPLE_DURATION - EPS) return []
  const dt = Math.max(0, since)
  const u = cleanZero(clamp(c?.lastSource?.u, -1, 1, 0))
  const out = []
  for (let i = 0; i < RING_DELAYS.length; i += 1) {
    const age = dt - RING_DELAYS[i]
    if (age < -EPS || age >= RING_LIFE - EPS) continue
    const a = Math.max(0, age)
    const p = a / RING_LIFE
    out.push({
      u,
      r: 1.5 + a * 14,
      alpha: (0.62 - i * 0.14) * (1 - p)
    })
  }
  return out
}

// Surface vertical offset (mm) at normalised width x in [-1, 1]; at most 1.4 mm,
// exact 0 at the walls (x = ±1), and 0 when calm or with reduced motion.
export function waveAt(x, c, t, still = false) {
  if (still || !c) return 0
  if (typeof x !== 'number' || !Number.isFinite(x) || x <= -1 || x >= 1) return 0
  if (typeof t !== 'number' || !Number.isFinite(t)) return 0
  const stir = clamp(c.vis?.stir, 0, 1.5, 0)
  const since = sinceInject(c, t)
  const inject = since >= -EPS && since < RIPPLE_DURATION - EPS
    ? (1 - Math.max(0, since) / RIPPLE_DURATION) * 0.85
    : 0
  const amp = Math.min(1.4, stir * 0.9 + inject)
  if (!(amp > 0)) return 0
  const env = 1 - x * x
  const u0 = clamp(c.lastSource?.u, -1, 1, 0)
  const wave = 0.7 * Math.cos((x - u0) * 5.2 - t * 7.5) + 0.3 * Math.sin(x * 9.5 - t * 11.2)
  return cleanZero(amp * env * wave)
}

// Small crown droplets (mm) during the 0.3 s after an addition from above (v > 0.9) only.
export function splash(c, t, still = false) {
  if (still) return []
  const v = c?.lastSource?.v
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0.9) return []
  const since = sinceInject(c, t)
  if (since < -EPS || since >= SPLASH_DURATION - EPS) return []
  const p = Math.max(0, since) / SPLASH_DURATION
  const lift = 4 * p * (1 - p)
  const out = []
  for (let i = 0; i < CROWN.length; i += 1) {
    const d = CROWN[i]
    out.push({
      dx: cleanZero(d.dir * (1 + d.spread * p)),
      dy: cleanZero(d.peak * lift),
      r: d.r0 * (1 - 0.5 * p)
    })
  }
  return out
}

// Vertical elongation factor (1..2.2) of a falling drop from its speed vy (mm/s).
export function dropStretch(drop, still = false) {
  if (still) return 1
  const speed = Math.abs(num(drop?.vy, 0))
  return Math.min(2.2, 1 + speed / 2500)
}

// Stream profile [{y, dx, r}] in mm from y0 down to y1: thinning downward with a
// slight travelling wobble; top radius matches the existing 2D/3D renderers.
export function streamProfile(stream, t, still = false, n = 12) {
  if (!stream) return []
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return []
  const count = Math.min(1000, Math.floor(n))
  const y0 = num(stream.y0, 0)
  const y1 = num(stream.y1, 0)
  const rate = Math.max(0, num(stream.rate, 0))
  const rTop = Math.max(0.9, Math.min(3.5, Math.sqrt(rate) * 0.6))
  const tFinite = typeof t === 'number' && Number.isFinite(t)
  const span = Math.abs(y0 - y1)
  const wobbleAmp = still || !tFinite ? 0 : Math.min(1.4, span * 0.03)
  const out = []
  for (let i = 0; i < count; i += 1) {
    const s = count === 1 ? 0 : i / (count - 1)
    const y = cleanZero(y0 + (y1 - y0) * s)
    const r = rTop / Math.pow(1 + 2.5 * s, 0.25)
    const dx = wobbleAmp === 0
      ? 0
      : cleanZero(wobbleAmp * Math.sin(s * Math.PI * 0.9) * Math.sin(s * 7.5 - t * 14))
    out.push({ y, dx, r })
  }
  return out
}
