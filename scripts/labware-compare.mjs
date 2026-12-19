// Blender labware trial: same simulation states, same camera, same lighting, two builds → screenshots + load & colour numbers.
// Usage:
//   node scripts/labware-compare.mjs <distDir> <outDir> [sceneId,...]
//   node scripts/labware-compare.mjs --pair <beforeDir> <afterDir> <outDir> [sceneId,...]
import path from 'node:path'
import fs from 'node:fs/promises'
import { preview } from 'vite'
import { chromium } from 'playwright-core'
import { createSim, stepOnce, H } from '../src/dlab/engine/sim.js'
import { EQUIPMENT, halfWidthAt, levelForVolume } from '../src/dlab/data/equipment.js'
import { coatCoverage, byId, isContainer, volumeOf, homogenize } from '../src/dlab/engine/processes.js'

const COLOR_DIST_THRESHOLD = 25

// Extra camera angles captured via real mouse drag on empty canvas space (fractions of canvas height).
// OrbitControls with reducedMotion (damping off) rotates deterministically: +x orbits camera left, +y orbits higher.
const EXTRA_VIEWS = [
  { suffix: 'left', rx: 0.15, ry: 0 },
  { suffix: 'top', rx: 0, ry: 0.135 }
]

// States come from the real engine, stepped in Node, so both builds draw exactly the same bench.
function bench(build, seconds = 0, { uniform = false } = {}) {
  const sim = createSim(7)
  for (const o of [...sim.state.objects]) sim.dispatch({ type: 'remove', id: o.id }, { record: false })
  const put = (equipmentType, x, fill = [], y = 0) => {
    const { id } = sim.dispatch({ type: 'add', equipmentType, x, y }, { record: false })
    for (const [reagent, mL] of fill) sim.dispatch({ type: 'addReagentTo', id, reagent, mL }, { record: false, confirmed: true })
    return id
  }
  const nail = (to, massG = 2) => {
    const o = byId(sim.state, to)
    const tool = put('tongs', o.x, [], 170)
    sim.dispatch({ type: 'pick', tool, reagent: 'fe', massG }, { confirmed: true, record: false })
    sim.dispatch({ type: 'release', tool }, { confirmed: true, record: false })
    sim.dispatch({ type: 'remove', id: tool }, { record: false })
  }
  build({ sim, put, nail })
  const steps = Math.round(seconds / H)
  for (let i = 0; i < steps; i += 1) stepOnce(sim.state)
  if (uniform) {
    for (const o of sim.state.objects) if (isContainer(o)) homogenize(o)
  }
  sim.state.paused = true
  return sim.state
}

const iron = (seconds, fill = [['cuso4', 40]]) => bench(({ put, nail }) => nail(put('beaker100', 300, fill)), seconds)
const tilted = (type, mL, angle = 0.5, y = 40) => {
  const s = bench(({ put }) => { put(type, 300, [['cuso4', mL]]) }, 2, { uniform: true })
  const c = s.objects.find(o => o.type === type)
  c.angle = angle
  c.y = y
  return s
}

const SCENES = {
  // Existing scenes (ids and states preserved)
  glass: { state: () => bench(({ put }) => { put('beaker100', 200); put('beaker100', 280, [['cuso4', 60]]); put('testTube', 340); put('testTube', 375, [['cuso4', 8]]) }, 2) },
  'nail-dry': { state: () => bench(({ sim, put }) => {
    const tool = put('tongs', 300, [], 60)
    sim.dispatch({ type: 'pick', tool, reagent: 'fe', massG: 2 }, { confirmed: true, record: false })
    put('beaker100', 360)
  }, 1) },
  'nail-00s': { state: () => iron(1.5), focus: true },
  'nail-05s': { state: () => iron(5), focus: true },
  'nail-15s': { state: () => iron(15), focus: true },
  'nail-60s': { state: () => iron(60), focus: true },
  'nail-limited': { state: () => iron(120, [['water', 39], ['cuso4', 1]]), focus: true }, // Cu²⁺ runs out: partial coat for good
  'nail-tilted': { state: () => { const s = iron(15); const c = s.objects.find(o => o.type === 'beaker100'); c.angle = 0.6; c.y = 40; return s } },
  'nail-tube': { state: () => bench(({ put, nail }) => nail(put('testTube', 300, [['cuso4', 12]])), 15), focus: true },

  // New labware visual QA scenes
  trio: { state: () => bench(({ put }) => { put('beaker250', 180); put('flask', 290); put('cylinder', 380) }) },
  'trio-cu': {
    state: () => bench(({ put }) => {
      put('beaker250', 180, [['cuso4', 150]])
      put('flask', 290, [['cuso4', 60]])
      put('cylinder', 380, [['cuso4', 30]])
    }, 2, { uniform: true }),
    views: EXTRA_VIEWS
  },
  pale: {
    state: () => bench(({ put }) => {
      put('beaker100', 200, [['water', 65]])
      put('flask', 300, [['water', 48], ['cuso4', 12]])
      put('cylinder', 390, [['water', 24], ['fecl3', 6]])
    }, 2, { uniform: true })
  },
  dark: {
    state: () => bench(({ put }) => {
      put('beaker250', 190, [['kmno4', 150]])
      put('flask', 300, [['kmno4', 60]])
      put('testTube', 385, [['kmno4', 12]])
    }, 2, { uniform: true })
  },
  precipitate: {
    state: () => bench(({ put }) => {
      put('beaker250', 160, [['cuso4', 60], ['naoh', 80]])
      put('flask', 265, [['cuso4', 25], ['naoh', 35]])
      put('testTube', 340, [['cuso4', 5], ['naoh', 7]])
      put('beaker100', 415, [['fecl3', 30], ['naoh', 35]])
    }, 20)
  },
  crowd: {
    state: () => bench(({ put }) => {
      const vessels = [
        ['beaker100', []],
        ['beaker100', [['cuso4', 60]]],
        ['beaker250', []],
        ['beaker250', [['fecl3', 150]]],
        ['flask', []],
        ['flask', [['cuso4', 60]]],
        ['cylinder', []],
        ['cylinder', [['kmno4', 30]]],
        ['testTube', []],
        ['testTube', [['cuso4', 12]]]
      ]
      vessels.forEach(([type, fill], i) => put(type, 100 + i * 78, fill))
    }, 2, { uniform: true })
  },
  tilt250: { state: () => tilted('beaker250', 125) },
  tiltcyl: { state: () => tilted('cylinder', 25) },
  tiltflask: { state: () => tilted('flask', 50) },
  'close-beaker250': {
    state: () => bench(({ put }) => { put('beaker250', 300, [['cuso4', 150]]) }, 2, { uniform: true }),
    focus: s => s.objects.find(o => o.type === 'beaker250')?.id,
    clearSelection: true
  },
  'close-flask': {
    state: () => bench(({ put }) => { put('flask', 300, [['cuso4', 60]]) }, 2, { uniform: true }),
    focus: s => s.objects.find(o => o.type === 'flask')?.id,
    clearSelection: true,
    views: EXTRA_VIEWS
  },
  'close-cylinder': {
    state: () => bench(({ put }) => { put('cylinder', 300, [['cuso4', 30]]) }, 2, { uniform: true }),
    focus: s => s.objects.find(o => o.type === 'cylinder')?.id,
    clearSelection: true
  }
}

// Generalised focus target: true keeps legacy solid focus; string matches object id or equipment type; function returns an object id.
function resolveFocus(state, focus) {
  if (!focus) return null
  if (focus === true) return state.objects.find(o => o.type === 'solid')?.id ?? null
  if (typeof focus === 'function') return focus(state) ?? null
  return (state.objects.find(o => o.id === focus) || state.objects.find(o => o.type === focus))?.id ?? null
}

// World-space strip geometry through each vessel's liquid column (upright or tilted).
// Skips the bottom 25% (glass base / settled precipitate) and top 28% (meniscus / surface glare).
function liquidSpecs(state) {
  const out = []
  for (const o of state.objects) {
    if (!isContainer(o) || o.stock || o.condition === 'UNUSABLE') continue
    const mL = volumeOf(o)
    if (!(mL > 0.5)) continue
    const def = EQUIPMENT[o.type]
    const level = levelForVolume(o.type, Math.min(mL, def.capacityML))
    if (!(level > 2)) continue
    const a = -(o.angle || 0)
    const toWorld = (lx, ly) => {
      const dy = ly - def.h / 2
      return [o.x + lx * Math.cos(a) - dy * Math.sin(a), o.y + def.h / 2 + lx * Math.sin(a) + dy * Math.cos(a)]
    }
    const innerR = halfWidthAt(def, level * 0.5)
    // If a nail leans right inside an upright vessel, shift the sampling strip left so we measure liquid, not metal.
    const hasSolid = state.objects.some(s => s.type === 'solid' && s.in === o.id && s.massG > 0)
    const offsetForNail = hasSolid && Math.abs(o.angle || 0) <= 0.02
    const cx = offsetForNail ? -innerR * 0.42 : 0
    const hw = Math.max(1.2, innerR * (offsetForNail ? 0.18 : 0.3))
    const lyLo = 2 + level * 0.25
    const lyHi = 2 + level * 0.72
    const lyMid = (lyLo + lyHi) / 2
    out.push({
      id: o.id,
      code: o.code || null,
      type: o.type,
      mL: +mL.toFixed(1),
      p0: toWorld(cx, lyLo),
      p1: toWorld(cx, lyHi),
      pL: toWorld(cx - hw, lyMid),
      pR: toWorld(cx + hw, lyMid)
    })
  }
  return out
}

// Approximate world bounding rectangles of bench objects, used to keep orbit mouse drags on empty canvas space.
function objectBoxes(state) {
  return state.objects.filter(o => !(o.type === 'solid' && o.in)).map(o => {
    const def = EQUIPMENT[o.type] || { w: 20, h: 20 }
    const pad = Math.abs(o.angle || 0) > 0.02 ? def.h * 0.4 : 0
    return { x0: o.x - def.w / 2 - pad, x1: o.x + def.w / 2 + pad, y0: Math.max(0, o.y - pad), y1: o.y + def.h + pad }
  })
}

async function waitForSceneReady(page, { waitGlb = true } = {}) {
  // Let at least one frame run so Three.js schedules/starts any GLB fetches or camera updates.
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r())))
  if (waitGlb) {
    await page.waitForFunction(() => !window.__labwareNet || window.__labwareNet.inflight === 0, null, { timeout: 15000 })
    const glbSeen = await page.evaluate(() => window.__labwareNet?.glbSeen || 0)
    if (glbSeen > 0) {
      // Allow GLTFLoader.parseAsync microtasks to finish dressing meshes and call update().
      await page.waitForTimeout(120)
      await page.waitForFunction(() => !window.__labwareNet || window.__labwareNet.inflight === 0, null, { timeout: 15000 })
    }
  }
  // Wait 3 animation frames so WebGL finishes at least 2 full frames after dressing/camera changes.
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))
}

async function readSceneMeta(page, specs) {
  return page.evaluate(specs => {
    const L = window.ChemLabDynamicLab
    const cv = document.querySelector('.dlab-3d canvas')
    if (!cv) return null
    const r = cv.getBoundingClientRect()
    const vis = sel => {
      const el = document.querySelector(sel)
      if (!el || el.hidden || el.offsetParent === null) return null
      const b = el.getBoundingClientRect()
      return b.width > 0 && b.height > 0 ? b : null
    }
    const lib = vis('.dlab-lib')
    const side = vis('.dlab-side')
    const x0 = lib ? Math.max(0, Math.ceil(lib.right - r.left)) : 0
    const x1 = side ? Math.min(r.width, Math.floor(side.left - r.left)) : r.width
    const bench = {
      x: Math.round(x0),
      y: 0,
      w: Math.max(1, Math.round(x1 - x0)),
      h: Math.round(r.height),
      canvasW: Math.round(r.width),
      canvasH: Math.round(r.height)
    }
    const proj = ([wx, wy]) => {
      const p = L.worldToScreen3d?.(wx, wy)
      return p ? [p.x - r.left, p.y - r.top] : null
    }
    const strips = specs.map(s => {
      const p0 = proj(s.p0), p1 = proj(s.p1), pL = proj(s.pL), pR = proj(s.pR)
      if (!p0 || !p1 || !pL || !pR) return null
      const hwPx = Math.max(1, Math.min(20, Math.hypot(pR[0] - pL[0], pR[1] - pL[1]) / 2))
      return { id: s.id, code: s.code, type: s.type, mL: s.mL, p0, p1, hwPx }
    }).filter(Boolean)
    return { bench, strips, camera: L.camera3d?.() ?? null }
  }, specs)
}

// Median RGB along each projected liquid strip, on a blank helper page (immune to app CSP).
// Median, not mean: the strip crosses the printed scale, and ink is not liquid colour.
async function sampleLiquidStrips(samplerPage, pngBuf, meta) {
  if (!meta?.strips?.length) return []
  return samplerPage.evaluate(async ([b64, strips, bench]) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const w = img.naturalWidth
    const h = img.naturalHeight
    const c = window.__sampleCanvas || (window.__sampleCanvas = document.createElement('canvas'))
    c.width = w
    c.height = h
    const ctx = c.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, w, h)
    const sx = w / Math.max(1, bench.canvasW)
    const sy = h / Math.max(1, bench.canvasH)
    const bx0 = Math.max(0, Math.floor(bench.x * sx))
    const bx1 = Math.min(w, Math.ceil((bench.x + bench.w) * sx))
    const by0 = Math.max(0, Math.floor(bench.y * sy))
    const by1 = Math.min(h, Math.ceil((bench.y + bench.h) * sy))
    return strips.map(s => {
      const x0 = s.p0[0] * sx
      const y0 = s.p0[1] * sy
      const x1 = s.p1[0] * sx
      const y1 = s.p1[1] * sy
      const dx = x1 - x0
      const dy = y1 - y0
      const len = Math.hypot(dx, dy)
      const hw = Math.max(1, s.hwPx * ((sx + sy) / 2))
      const pad = Math.ceil(hw) + 1
      const minX = Math.max(bx0, Math.floor(Math.min(x0, x1) - pad))
      const maxX = Math.min(bx1 - 1, Math.ceil(Math.max(x0, x1) + pad))
      const minY = Math.max(by0, Math.floor(Math.min(y0, y1) - pad))
      const maxY = Math.min(by1 - 1, Math.ceil(Math.max(y0, y1) + pad))
      const channels = [[], [], []]
      const ux = len >= 1 ? dx / len : 0
      const uy = len >= 1 ? dy / len : 1
      const nx = -uy
      const ny = ux
      const mx = (x0 + x1) / 2
      const my = (y0 + y1) / 2
      for (let py = minY; py <= maxY; py += 1) {
        for (let px = minX; px <= maxX; px += 1) {
          let hit = false
          if (len >= 2) {
            const rx = px - x0
            const ry = py - y0
            const along = rx * ux + ry * uy
            const across = Math.abs(rx * nx + ry * ny)
            hit = along >= 0 && along <= len && across <= hw
          } else {
            hit = Math.hypot(px - mx, py - my) <= Math.max(2, hw)
          }
          if (!hit) continue
          const k = (py * w + px) * 4
          channels.forEach((c, i) => c.push(data[k + i]))
        }
      }
      const n = channels[0].length
      const rgb = n ? channels.map(c => c.sort((p, q) => p - q)[n >> 1]) : null
      return { id: s.id, code: s.code, type: s.type, mL: s.mL, rgb, pixels: n }
    })
  }, [pngBuf.toString('base64'), meta.strips, meta.bench])
}

async function findEmptyDrag(page, boxes, { rx, ry }) {
  return page.evaluate(([boxes, rx, ry]) => {
    const L = window.ChemLabDynamicLab
    const cv = document.querySelector('.dlab-3d canvas')
    const r = cv.getBoundingClientRect()
    const vis = sel => {
      const el = document.querySelector(sel)
      if (!el || el.hidden || el.offsetParent === null) return null
      const b = el.getBoundingClientRect()
      return b.width > 0 && b.height > 0 ? b : null
    }
    const lib = vis('.dlab-lib')
    const side = vis('.dlab-side')
    const bar = vis('.dlab-actionbar')
    const dock = vis('.dlab-dock')
    const freeL = (lib ? Math.max(r.left, lib.right) : r.left) + 14
    const freeR = (side ? Math.min(r.right, side.left) : r.right) - 14
    const freeT = (bar ? Math.max(r.top, bar.bottom) : r.top) + 14
    const freeB = (dock ? Math.min(r.bottom, dock.top) : r.bottom) - 14
    const dx = Math.round(r.height * rx)
    const dy = Math.round(r.height * ry)
    const screenBoxes = boxes.map(b => {
      const a = L.worldToScreen3d?.(b.x0, b.y0)
      const c = L.worldToScreen3d?.(b.x1, b.y1)
      if (!a || !c) return null
      return { x0: Math.min(a.x, c.x) - 24, x1: Math.max(a.x, c.x) + 24, y0: Math.min(a.y, c.y) - 24, y1: Math.max(a.y, c.y) + 24 }
    }).filter(Boolean)
    const clear = (x, y) => {
      if (x < freeL || x > freeR || y < freeT || y > freeB) return false
      if (document.elementFromPoint(x, y) !== cv) return false
      return !screenBoxes.some(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)
    }
    // Deterministic scan starting at the upper-left empty wall so both builds drag the exact same vector.
    for (let y = Math.round(freeT + 10); y <= Math.round(freeB - Math.max(0, dy)); y += 28) {
      for (let x = Math.round(freeL + 10); x <= Math.round(freeR - Math.max(0, dx)); x += 36) {
        if (clear(x, y) && clear(x + dx, y + dy)) return { sx: x, sy: y, ex: x + dx, ey: y + dy }
      }
    }
    const sx = Math.round(freeL + 12)
    const sy = Math.round(freeT + 12)
    return { sx, sy, ex: sx + dx, ey: sy + dy }
  }, [boxes, rx, ry])
}

async function runCapture(distArg, outArg, pickArg) {
  const dist = path.resolve(distArg || 'dist')
  const out = path.resolve(outArg || 'test-results/labware')
  const pick = pickArg ? pickArg.split(',').map(s => s.trim()).filter(Boolean) : null
  await fs.mkdir(out, { recursive: true })

  // Pre-build every selected scene state once in Node so light & dark draw identical states without double-stepping.
  const plan = []
  for (const [id, sc] of Object.entries(SCENES)) {
    const wantBase = !pick || pick.includes(id)
    const wantedViews = (sc.views || []).filter(v => !pick || pick.includes(id) || pick.includes(`${id}@${v.suffix}`))
    if (!wantBase && !wantedViews.length) continue
    const state = sc.state()
    const solid = state.objects.find(o => o.type === 'solid') || null
    plan.push({
      id,
      sc,
      state,
      solid,
      focusId: resolveFocus(state, sc.focus),
      wantBase,
      wantedViews,
      specs: liquidSpecs(state),
      boxes: objectBoxes(state)
    })
  }

  const server = await preview({ build: { outDir: dist }, preview: { port: 4800 + Math.floor(Math.random() * 400) }, logLevel: 'silent' })
  const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
  const report = []
  try {
    await Promise.all(['light', 'dark'].map(async theme => {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
      const page = await ctx.newPage()
      const samplerPage = await browser.newPage()
      const errors = []
      page.on('pageerror', e => errors.push(String(e)))
      page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/api\/|404|X4122/.test(m.text())) errors.push(m.text()) })
      await page.addInitScript(() => {
        try { localStorage.setItem('chemlab-dlab-onboarded', '1') } catch {}
        const origFetch = window.fetch.bind(window)
        let inflight = 0
        let glbSeen = 0
        window.__labwareNet = {
          get inflight() { return inflight },
          get glbSeen() { return glbSeen },
          reset() { glbSeen = 0 }
        }
        window.fetch = function (...args) {
          const req = args[0]
          const url = typeof req === 'string' ? req : req?.url || req?.href || ''
          if (!/\.glb(?:[?#]|$)/i.test(url)) return origFetch(...args)
          inflight += 1
          glbSeen += 1
          const done = () => { inflight = Math.max(0, inflight - 1) }
          return origFetch(...args).then(res => {
            try { res.clone().arrayBuffer().then(done, done) }
            catch { done() }
            return res
          }, err => { done(); throw err })
        }
      })
      await page.goto(`${server.resolvedUrls.local[0]}#dlab`)
      await page.waitForFunction(() => window.ChemLabDynamicLab?.ready)
      await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)

      const captureOne = async (captureId, item, openMs, gpu) => {
        // Hide the transient 3D tip toast so it never obscures lower vessels or contaminates colour strips.
        await page.evaluate(() => { const t = document.querySelector('.dlab-toast'); if (t) t.hidden = true })
        const meta = await readSceneMeta(page, item.specs)
        const pngBuf = await page.locator('.dlab-3d canvas').screenshot({ path: path.join(out, `${captureId}-${theme}.png`) })
        const liquids = await sampleLiquidStrips(samplerPage, pngBuf, meta)
        const glb = await page.evaluate(() => performance.getEntriesByType('resource').filter(r => /\.glb|GLTFLoader/.test(r.name)).map(r => ({ file: r.name.split('/').pop(), bytes: r.decodedBodySize, ms: Math.round(r.duration) })))
        report.push({
          id: captureId,
          theme,
          openMs,
          gpu,
          coverage: item.solid ? +coatCoverage(item.solid).toFixed(3) : null,
          bench: meta?.bench ?? null,
          camera: meta?.camera ?? null,
          liquids,
          glb,
          errors: errors.splice(0)
        })
      }

      for (const item of plan) {
        const row = await page.evaluate(async ([state, focusId, clearSel]) => {
          const L = window.ChemLabDynamicLab
          if (L.is3d()) await L.toggle3d()
          Object.assign(L.state, state)
          L.select(null)
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
          window.__labwareNet?.reset()
          const t0 = performance.now()
          await L.toggle3d()
          const open = performance.now() - t0
          const toast = document.querySelector('.dlab-toast')
          if (toast) toast.hidden = true
          if (focusId) {
            L.select(focusId)
            document.querySelector('[data-tb="focus3d"]')?.click()
            if (clearSel) L.select(null)
          }
          const gl = document.createElement('canvas').getContext('webgl')
          const info = gl?.getExtension('WEBGL_debug_renderer_info')
          const gpu = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null
          gl?.getExtension('WEBGL_lose_context')?.loseContext()
          return { openMs: Math.round(open), gpu }
        }, [item.state, item.focusId, Boolean(item.sc.clearSelection)])

        await waitForSceneReady(page, { waitGlb: true })
        if (item.wantBase) await captureOne(item.id, item, row.openMs, row.gpu)

        let needReset = false
        for (const view of item.wantedViews) {
          if (needReset) {
            await page.evaluate(([focusId, clearSel]) => {
              const L = window.ChemLabDynamicLab
              document.querySelector('[data-tb="home3d"]')?.click()
              if (focusId) {
                L.select(focusId)
                document.querySelector('[data-tb="focus3d"]')?.click()
                if (clearSel) L.select(null)
              }
            }, [item.focusId, Boolean(item.sc.clearSelection)])
            await waitForSceneReady(page, { waitGlb: false })
          }
          const drag = await findEmptyDrag(page, item.boxes, view)
          await page.mouse.move(drag.sx, drag.sy)
          await page.mouse.down()
          await page.mouse.move(drag.ex, drag.ey, { steps: 10 })
          await page.mouse.up()
          await page.mouse.move(2, 2)
          await waitForSceneReady(page, { waitGlb: false })
          await captureOne(`${item.id}@${view.suffix}`, item, 0, row.gpu)
          needReset = true
        }
      }

      await samplerPage.close()
      await ctx.close()
    }))
  }
  finally {
    await browser.close()
    await server.close()
  }

  // Deterministic report order: scene order then light/dark.
  const order = new Map()
  let idx = 0
  for (const item of plan) {
    if (item.wantBase) order.set(item.id, idx++)
    for (const v of item.wantedViews) order.set(`${item.id}@${v.suffix}`, idx++)
  }
  report.sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999) || (a.theme === 'light' ? -1 : 1))

  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 1))
  console.table(report.map(({ glb, errors, gpu, bench, camera, liquids, ...r }) => ({ ...r, liquids: liquids.length, glb: glb.length, errors: errors.length })))
  console.log(report[0]?.gpu, [...new Set(report.flatMap(r => r.errors))].slice(0, 5))
  if (report.some(r => r.errors.length)) process.exitCode = 1
}

async function readJsonSafe(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')) }
  catch { return [] }
}

async function readPngBase64(file) {
  try { return (await fs.readFile(file)).toString('base64') }
  catch { return null }
}

async function discoverSceneIds(beforeDir, afterDir, beforeReport, afterReport, pick) {
  const seen = new Set()
  const ordered = []
  const add = id => {
    if (!id || seen.has(id)) return
    if (pick && !pick.includes(id) && !pick.includes(id.split('@')[0])) return
    seen.add(id)
    ordered.push(id)
  }
  for (const r of afterReport) add(r.id)
  for (const r of beforeReport) add(r.id)
  for (const dir of [afterDir, beforeDir]) {
    try {
      for (const name of await fs.readdir(dir)) {
        const m = name.match(/^(.+)-(?:light|dark)\.png$/)
        if (m) add(m[1])
      }
    } catch {}
  }
  return ordered
}

async function runPair(beforeArg, afterArg, outArg, pickArg) {
  if (!beforeArg || !afterArg || !outArg) {
    console.error('Usage: node scripts/labware-compare.mjs --pair <beforeDir> <afterDir> <outDir> [sceneId,...]')
    process.exitCode = 1
    return
  }
  const beforeDir = path.resolve(beforeArg)
  const afterDir = path.resolve(afterArg)
  const outDir = path.resolve(outArg)
  const pick = pickArg ? pickArg.split(',').map(s => s.trim()).filter(Boolean) : null
  await fs.mkdir(outDir, { recursive: true })

  const [beforeReport, afterReport] = await Promise.all([
    readJsonSafe(path.join(beforeDir, 'report.json')),
    readJsonSafe(path.join(afterDir, 'report.json'))
  ])
  const beforeMap = new Map(beforeReport.map(r => [`${r.id}|${r.theme}`, r]))
  const afterMap = new Map(afterReport.map(r => [`${r.id}|${r.theme}`, r]))
  const sceneIds = await discoverSceneIds(beforeDir, afterDir, beforeReport, afterReport, pick)

  const browser = await chromium.launch({ headless: true, channel: 'chromium' })
  let pairedCount = 0
  try {
    const page = await browser.newPage()
    for (const id of sceneIds) {
      const tiles = await Promise.all([
        { label: `${id} · before (light)`, file: path.join(beforeDir, `${id}-light.png`), bench: beforeMap.get(`${id}|light`)?.bench ?? null },
        { label: `${id} · after (light)`, file: path.join(afterDir, `${id}-light.png`), bench: afterMap.get(`${id}|light`)?.bench ?? null },
        { label: `${id} · before (dark)`, file: path.join(beforeDir, `${id}-dark.png`), bench: beforeMap.get(`${id}|dark`)?.bench ?? null },
        { label: `${id} · after (dark)`, file: path.join(afterDir, `${id}-dark.png`), bench: afterMap.get(`${id}|dark`)?.bench ?? null }
      ].map(async t => ({ label: t.label, bench: t.bench, b64: await readPngBase64(t.file) })))

      if (tiles.every(t => !t.b64)) continue

      const dataUrl = await page.evaluate(async tiles => {
        const imgs = await Promise.all(tiles.map(async t => {
          if (!t.b64) return null
          const img = new Image()
          img.src = `data:image/png;base64,${t.b64}`
          await img.decode()
          return img
        }))
        const crops = tiles.map((t, i) => {
          const img = imgs[i]
          if (!img) return null
          const w = img.naturalWidth
          const h = img.naturalHeight
          if (t.bench && t.bench.canvasW > 0 && t.bench.canvasH > 0) {
            const sx = w / t.bench.canvasW
            const sy = h / t.bench.canvasH
            const x = Math.max(0, Math.min(w - 1, Math.round(t.bench.x * sx)))
            const y = Math.max(0, Math.min(h - 1, Math.round(t.bench.y * sy)))
            const cw = Math.max(1, Math.min(w - x, Math.round(t.bench.w * sx)))
            const ch = Math.max(1, Math.min(h - y, Math.round(t.bench.h * sy)))
            return { x, y, w: cw, h: ch }
          }
          // Fallback if paired with an older report lacking bench bounds: drop typical left/right drawers.
          const x = Math.round(w * 0.22)
          return { x, y: 0, w: Math.max(1, Math.round(w * 0.54)), h }
        })
        const valid = crops.filter(Boolean)
        const cellW = Math.max(...valid.map(c => c.w))
        const cellH = Math.max(...valid.map(c => c.h))
        const pad = 4
        const capH = 26
        const canvas = window.__pairCanvas || (window.__pairCanvas = document.createElement('canvas'))
        canvas.width = cellW * 2 + pad * 3
        canvas.height = (cellH + capH) * 2 + pad * 3
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#0f172a'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.font = '600 13px system-ui, sans-serif'
        ctx.textBaseline = 'middle'
        const slots = [[0, 0], [1, 0], [0, 1], [1, 1]]
        slots.forEach(([col, row], i) => {
          const ox = pad + col * (cellW + pad)
          const oy = pad + row * (cellH + capH + pad)
          ctx.fillStyle = '#1e293b'
          ctx.fillRect(ox, oy, cellW, capH)
          ctx.fillStyle = '#e2e8f0'
          ctx.fillText(tiles[i].label, ox + 10, oy + capH / 2)
          const img = imgs[i]
          const crop = crops[i]
          if (img && crop) {
            ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, ox, oy + capH, cellW, cellH)
          } else {
            ctx.fillStyle = '#111827'
            ctx.fillRect(ox, oy + capH, cellW, cellH)
            ctx.fillStyle = '#94a3b8'
            ctx.fillText('(missing)', ox + 12, oy + capH + 24)
          }
        })
        return canvas.toDataURL('image/png')
      }, tiles)

      const b64Out = dataUrl.replace(/^data:image\/png;base64,/, '')
      await fs.writeFile(path.join(outDir, `${id}.png`), Buffer.from(b64Out, 'base64'))
      pairedCount += 1
    }
    await page.close()
  }
  finally {
    await browser.close()
  }

  // Numeric liquid colour check: compare median strip RGB for every liquid vessel between before and after.
  const colorChecks = []
  const cameraDrifts = []
  for (const id of sceneIds) {
    for (const theme of ['light', 'dark']) {
      const b = beforeMap.get(`${id}|${theme}`)
      const a = afterMap.get(`${id}|${theme}`)
      if (!b || !a) continue
      if (b.camera?.pos && a.camera?.pos) {
        const dp = Math.hypot(...[0, 1, 2].map(k => a.camera.pos[k] - b.camera.pos[k]))
        const dt = Math.hypot(...[0, 1, 2].map(k => a.camera.target[k] - b.camera.target[k]))
        if (dp > 0.02 || dt > 0.02) cameraDrifts.push({ scene: id, theme, dp: +dp.toFixed(3), dt: +dt.toFixed(3) })
      }
      const aById = new Map((a.liquids || []).map(v => [v.id, v]))
      for (const [i, bv] of (b.liquids || []).entries()) {
        const av = aById.get(bv.id) || a.liquids?.[i]
        if (!bv?.rgb || !av?.rgb) continue
        const dist = Math.hypot(av.rgb[0] - bv.rgb[0], av.rgb[1] - bv.rgb[1], av.rgb[2] - bv.rgb[2])
        colorChecks.push({
          scene: id,
          theme,
          vesselId: bv.id,
          code: bv.code || null,
          type: bv.type,
          mL: bv.mL,
          before: bv.rgb,
          after: av.rgb,
          dist: +dist.toFixed(1),
          flagged: dist > COLOR_DIST_THRESHOLD
        })
      }
    }
  }

  const flagged = colorChecks.filter(c => c.flagged)
  const maxDist = colorChecks.length ? Math.max(...colorChecks.map(c => c.dist)) : 0
  await fs.writeFile(path.join(outDir, 'pair-report.json'), JSON.stringify({
    threshold: COLOR_DIST_THRESHOLD,
    pairedCount,
    maxDist,
    flaggedCount: flagged.length,
    cameraDrifts,
    colorChecks
  }, null, 1))

  if (colorChecks.length) {
    console.table(colorChecks.map(c => ({
      scene: c.scene,
      theme: c.theme,
      vessel: `${c.type}${c.code ? ` ${c.code}` : ''} (${c.vesselId})`,
      mL: c.mL,
      before: c.before.map(Math.round).join(','),
      after: c.after.map(Math.round).join(','),
      dist: c.dist,
      status: c.flagged ? `FLAG (>${COLOR_DIST_THRESHOLD})` : 'ok'
    })))
  } else {
    console.log('No liquid colour records found in before/after report.json.')
  }

  console.log(`Paired ${pairedCount} scenes -> ${outDir}`)
  if (cameraDrifts.length) console.log(`Camera mismatch detected in ${cameraDrifts.length} view(s):`, cameraDrifts)
  if (flagged.length) {
    console.log(`FLAGGED ${flagged.length}/${colorChecks.length} liquid strips with RGB distance > ${COLOR_DIST_THRESHOLD} (max ${maxDist}):`)
    for (const c of flagged) {
      console.log(`  - ${c.scene} [${c.theme}] ${c.type}${c.code ? ` ${c.code}` : ''} (${c.mL} mL): before=[${c.before.join(',')}] after=[${c.after.join(',')}] dist=${c.dist}`)
    }
  } else if (colorChecks.length) {
    console.log(`All ${colorChecks.length} liquid strips within RGB distance <= ${COLOR_DIST_THRESHOLD} (max ${maxDist}).`)
  }
}

if (process.argv[2] === '--pair') {
  await runPair(process.argv[3], process.argv[4], process.argv[5], process.argv[6])
} else {
  await runCapture(process.argv[2], process.argv[3], process.argv[4])
}
