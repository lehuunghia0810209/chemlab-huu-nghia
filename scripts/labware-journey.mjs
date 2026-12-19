// Blender labware trial: the same real pointer actions on two builds (3D view). Picking, drag, pour, reset and the
// nail must behave the same with the Blender meshes; also frame rate, GLB timing and the offline/blocked-file fallback.
// Usage: node scripts/labware-journey.mjs <distBefore> <distAfter> [out.json]
import path from 'node:path'
import fs from 'node:fs/promises'
import { preview } from 'vite'
import { chromium } from 'playwright-core'

const [before, after, out] = process.argv.slice(2)
const GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']

async function open(dist, { args = GPU, block = false } = {}) {
  const server = await preview({ build: { outDir: path.resolve(dist) }, preview: { port: 5300 + Math.floor(Math.random() * 600) }, logLevel: 'silent' })
  const browser = await chromium.launch({ headless: true, channel: 'chromium', args })
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' })).newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/api\/|404|X4122|ERR_FAILED|GL Driver|software|Service Worker/i.test(m.text())) errors.push(m.text()) })
  if (block) await page.route('**/*.glb', r => r.abort())
  await page.addInitScript(() => { try { localStorage.setItem('chemlab-dlab-onboarded', '1') } catch {} })
  await page.goto(`${server.resolvedUrls.local[0]}#dlab`)
  await page.waitForFunction(() => window.ChemLabDynamicLab?.ready)
  const run = (fn, arg) => page.evaluate(([f, a]) => new Function('L', 'a', `return (${f})(L, a)`)(window.ChemLabDynamicLab, a), [fn.toString(), arg])
  return { page, run, errors, close: async () => { await browser.close(); await server.close() } }
}
const lay = (L, spec) => {
  L.dispatch({ type: 'cleanup' }, { record: false })
  for (const o of [...L.state.objects]) L.dispatch({ type: 'remove', id: o.id }, { record: false })
  const ids = {}
  for (const [name, [equipmentType, x, fill = [], solid]] of Object.entries(spec)) {
    const id = ids[name] = L.dispatch({ type: 'add', equipmentType, x, y: 0 }, { record: false }).id
    for (const [reagent, mL] of fill) L.dispatch({ type: 'addReagentTo', id, reagent, mL }, { record: false, confirmed: true })
    if (!solid) continue
    const tool = L.dispatch({ type: 'add', equipmentType: 'tongs', x, y: 170 }, { record: false }).id
    L.dispatch({ type: 'pick', tool, reagent: solid, massG: 2 }, { record: false, confirmed: true })
    L.dispatch({ type: 'release', tool }, { record: false, confirmed: true })
    L.dispatch({ type: 'remove', id: tool }, { record: false })
  }
  L.markInitial()
  return ids
}

async function journey(dist, opts) {
  const { page, run, errors, close } = await open(dist, opts)
  const r = {}
  const ids = await run(lay, { A: ['beaker100', 200, [['cuso4', 60]]], B: ['beaker100', 300], T: ['testTube', 370, [['cuso4', 8]]], N: ['beaker100', 440, [['cuso4', 40]], 'fe'], G: ['beaker250', 540], F: ['flask', 640], C: ['cylinder', 720] })
  const name = id => Object.keys(ids).find(k => ids[k] === id) || (id ? 'nail' : null)
  await page.waitForTimeout(700)
  await run(L => { L.state.paused = true })
  await run(L => L.toggle3d())
  await page.waitForTimeout(1200)
  const at = (x, y) => run((L, p) => L.worldToScreen3d(...p), [x, y])

  // Pick map: what a click selects on a grid over every object (inside, on the wall, at the rim, just outside).
  r.picks = {}
  for (const [key, x, w, h] of [['B', 300, 56, 70], ['T', 370, 18, 110], ['N', 440, 56, 70], ['G', 540, 72, 92], ['F', 640, 64, 86], ['C', 720, 26, 130]]) {
    const row = []
    for (const fy of [0.08, 0.3, 0.6, 0.97]) for (const fx of [-0.45, -0.2, 0.2, 0.45]) {
      const p = await at(x + fx * w, fy * h)
      await run(L => L.select(null))
      // Straight to the canvas: labels and the action bar float above it and would swallow some of the grid points.
      await page.evaluate(p => document.querySelector('.dlab-3d canvas').dispatchEvent(new MouseEvent('click', { clientX: p.x, clientY: p.y, bubbles: true })), p)
      await page.waitForTimeout(50) // a selection may pan the camera: let it draw before the next projection
      row.push(name(await run(L => L.selected())) ?? '-')
    }
    r.picks[key] = row.join(' ')
  }
  // The nail itself, through the glass: at its foot (where the engine has it) and half-way up its drawn length.
  r.nailPick = []
  const foot = await run(L => { const s = L.state.objects.find(o => o.type === 'solid'); return [s.x, s.y] })
  for (const [dx, dy] of [[0, 4], [10, 14]]) {
    await run(L => L.select(null))
    await page.waitForTimeout(50)
    const p = await at(foot[0] + dx, foot[1] + dy)
    await page.evaluate(p => document.querySelector('.dlab-3d canvas').dispatchEvent(new MouseEvent('click', { clientX: p.x, clientY: p.y, bubbles: true })), p)
    r.nailPick.push(name(await run(L => L.selected())))
  }
  // Pour: carry A above B, tilt with the wheel, hold, put down.
  await run(L => { L.state.paused = false; L.select(null) })
  const vol = () => run((L, i) => [L.describe(i.A).volumeML, L.describe(i.B).volumeML].map(v => +v.toFixed(1)), ids)
  r.volBefore = await vol()
  const from = await at(200, 20)
  const to = await at(252, 115)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 10 })
  for (let i = 0; i < 12; i += 1) { await page.mouse.wheel(0, 100); await page.waitForTimeout(60) }
  await page.waitForTimeout(1500)
  if (out) await page.locator('.dlab-3d canvas').screenshot({ path: path.join(path.dirname(out), `pour-${opts?.tag || 'after'}.png`) })
  r.tilt = await run((L, i) => +L.state.objects.find(o => o.id === i.A).angle.toFixed(2), ids)
  await page.mouse.up()
  await page.waitForTimeout(500)
  r.volAfter = await vol()
  r.poured = r.volAfter[1] > 5 && r.volAfter[0] < r.volBefore[0]
  // Drag the beaker that holds the nail: the nail comes along.
  const n0 = await at(440 + 20, 60)
  const n1 = await at(500 + 20, 60)
  await page.mouse.move(n0.x, n0.y); await page.mouse.down(); await page.mouse.move(n1.x, n1.y, { steps: 8 }); await page.mouse.up()
  r.nailBeakerMoved = await run((L, i) => { const N = L.state.objects.find(o => o.id === i.N); const s = L.state.objects.find(o => o.type === 'solid'); return N.x > 470 && s.in === N.id && Math.abs(s.x - N.x) < 25 }, ids)
  r.coat = await run(L => (L.state.objects.find(o => o.type === 'solid')?.coat?.Cu || 0) > 0)
  // Reset returns the starting bench, also in 3D.
  await run(L => L.reset())
  await page.waitForTimeout(400)
  r.reset = await run((L, i) => { const A = L.state.objects.find(o => o.id === i.A); return Math.abs(A.x - 200) < 1 && Math.abs(L.describe(i.A).volumeML - 60) < 0.5 && L.state.objects.length === 8 }, ids)
  // Reopening the view: no errors, no lost context.
  for (let i = 0; i < 5; i += 1) { await run(L => L.toggle3d()); await run(L => L.toggle3d()) }
  await run(L => { if (!L.is3d()) return L.toggle3d() })
  await page.waitForTimeout(500)
  r.reopened = await page.evaluate(() => document.querySelectorAll('.dlab-3d canvas').length === 1 && !document.querySelector('.is-context-lost'))
  r.glb = await page.evaluate(() => Object.fromEntries(performance.getEntriesByType('resource').filter(e => /\.glb/.test(e.name)).map(e => [e.name.split('/').pop().split('-')[0], Math.round(e.duration)])))
  r.errors = errors
  await close()
  return r
}
// Uncapped cost: frames per second with 8 beakers, 4 tubes, 2 nails — on the GPU and on software WebGL ("Tiết kiệm").
async function fps(dist, args) {
  const { page, run, close } = await open(dist, { args })
  const spec = {}
  for (let i = 0; i < 8; i += 1) spec[`b${i}`] = ['beaker100', 100 + i * 65, [['cuso4', 40]], i < 2 ? 'fe' : undefined]
  for (let i = 0; i < 4; i += 1) spec[`t${i}`] = ['testTube', 640 + i * 30, [['cuso4', 8]]]
  await run(lay, spec)
  await run(L => L.toggle3d())
  await page.waitForTimeout(2500)
  const v = await page.evaluate(() => new Promise(done => { let n = 0; const t0 = performance.now(); const f = t => { n += 1; if (t - t0 > 4000) done(+(n / (t - t0) * 1000).toFixed(1)); else requestAnimationFrame(f) }; requestAnimationFrame(f) }))
  await close()
  return v
}

const result = {}
const quick = process.env.JOURNEY_ONLY === '1'
;[result.before, result.after, result.blocked] = await Promise.all([journey(before, { tag: 'before' }), journey(after, { tag: 'after' }), journey(after, { block: true, tag: 'blocked' })])
// One at a time: parallel runs would share the GPU and spoil the numbers.
const uncapped = [...GPU, '--disable-gpu-vsync', '--disable-frame-rate-limit']
if (!quick) result.fpsGPU = { before: await fps(before, uncapped), after: await fps(after, uncapped) }
if (!quick) result.fpsSoftware = { before: await fps(before, ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), after: await fps(after, ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']) }
if (out) await fs.writeFile(out, JSON.stringify(result, null, 1))
for (const [k, v] of Object.entries(result)) console.log(k, JSON.stringify(v))
