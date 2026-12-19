// Lifecycle regression for the 3D labware view: guided labs, experiment library, save/load, reset/undo,
// toggle3d leaks, and delayed/aborted GLB loads across bench switches.
// Usage: node scripts/labware-lifecycle.mjs <distDir|url> [chromium|firefox|webkit]
import path from 'node:path'
import { preview } from 'vite'
import { chromium, firefox, webkit } from 'playwright-core'
import { GW, GH } from '../src/dlab/engine/processes.js'
import { GUIDED } from '../src/dlab/guided.js'
import { EXPERIMENTS } from '../src/dlab/data/experiments.js'

const engines = { chromium, firefox, webkit }
const engine = process.argv[3] || 'chromium'
if (!engines[engine]) {
  console.error(`Unknown browser "${engine}". Expected: chromium | firefox | webkit`)
  process.exit(2)
}

const guidedIds = GUIDED.map(g => g.id)
const expIds = EXPERIMENTS.map(e => e.id)
// A dist folder is served locally; an http(s) URL (a deployment) is tested as it is.
const target = process.argv[2] || 'dist'
const server = /^https?:/.test(target)
  ? { resolvedUrls: { local: [new URL('/', target).href] }, close: async () => {} }
  : await preview({ build: { outDir: path.resolve(target) }, preview: { port: 6200 + Math.floor(Math.random() * 500) }, logLevel: 'silent' })
const url = `${server.resolvedUrls.local[0]}#dlab`
const launchOpts = engine === 'chromium'
  ? { headless: true, channel: 'chromium', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }
  : { headless: true }
const browser = await engines[engine].launch(launchOpts)
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' })
const page = await context.newPage()

const errors = []
let ignoreNet = false
const isExpectedNetErr = msg => {
  const text = msg.text(), loc = msg.location()?.url || ''
  return /\.glb(\?|$)/i.test(loc) || /\.glb\b/i.test(text) || /Failed to load resource|net::ERR_|NetworkError|Load failed|cancelled|aborted|NS_ERROR_/i.test(text)
}
page.on('pageerror', e => errors.push(`pageerror: ${e}`))
page.on('console', m => {
  if (m.type() !== 'error') return
  if (ignoreNet && isExpectedNetErr(m)) return
  errors.push(`console.error: ${m.text()}`)
})

const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
const open3d = async () => {
  await page.waitForFunction(() => window.ChemLabDynamicLab?.ready)
  await page.evaluate(async () => { if (!window.ChemLabDynamicLab.is3d()) await window.ChemLabDynamicLab.toggle3d() })
}
const loopAdvances = async () => {
  const is3d = await page.evaluate(() => window.ChemLabDynamicLab.is3d())
  if (!is3d) return { ok: false, note: '3D view is closed' }
  const t0 = await page.evaluate(() => { window.ChemLabDynamicLab.state.paused = false; return window.ChemLabDynamicLab.state.t })
  await page.waitForTimeout(350)
  let t1 = await page.evaluate(() => window.ChemLabDynamicLab.state.t)
  if (!(t1 > t0)) {
    await page.waitForTimeout(500)
    t1 = await page.evaluate(() => window.ChemLabDynamicLab.state.t)
  }
  return { ok: t1 > t0, note: t1 > t0 ? '' : `loop stopped (t=${t1})` }
}

let total = 0
let failed = 0
async function run(name, fn, { allowNetErrors = false } = {}) {
  total += 1
  errors.length = 0
  ignoreNet = allowNetErrors
  let note = ''
  let alive = { ok: false, note: '' }
  try {
    note = (await fn()) || ''
    alive = await loopAdvances()
  }
  catch (e) {
    errors.push(String(e))
  }
  finally {
    ignoreNet = false
  }
  const ok = !note && alive.ok && !errors.length
  if (!ok) failed += 1
  const detail = [note, alive.note, errors[0]].filter(Boolean).join('; ')
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` — ${detail}`}`)
}

try {
  await page.addInitScript(() => { try { localStorage.setItem('chemlab-dlab-onboarded', '1') } catch {} })
  await page.goto(url)
  await open3d()

  // 1. Every guided lab via startGuided in sequence
  await run('1. guided labs in sequence', async () => {
    for (const id of guidedIds) {
      await page.evaluate(id => { window.ChemLabDynamicLab.startGuided(id) }, id)
      await page.waitForTimeout(150)
      const a = await loopAdvances()
      if (!a.ok || errors.length) return `guided ${id}: ${a.note || errors[0]}`
    }
  })

  // 2. layOut every EXPERIMENTS id in sequence
  await run('2. layOut all EXPERIMENTS in sequence', async () => {
    for (let i = 0; i < expIds.length; i += 1) {
      const id = expIds[i]
      const laid = await page.evaluate(id => window.ChemLabDynamicLab.layOut(id), id)
      if (!laid) return `layOut(${id}) returned false`
      await frames()
      if (errors.length) return `exp ${id}: ${errors[0]}`
      if (i < expIds.length - 1) await page.evaluate(() => window.ChemLabDynamicLab.undo())
    }
  })

  // 3. Save then load() across different benches
  await run('3. save and load across different benches', async () => {
    const saveBench = async (guidedId, label) => {
      await page.evaluate(id => { window.ChemLabDynamicLab.startGuided(id) }, guidedId)
      await page.waitForTimeout(100)
      return page.evaluate(async name => {
        const d = window.ChemLabDynamicLab
        const rec = await d.save(name)
        return rec?.id || (await d.list()).find(x => x.name === name)?.id || null
      }, label)
    }
    const idA = await saveBench(guidedIds[0], 'lifecycle-a')
    const idB = await saveBench(guidedIds[2 % guidedIds.length], 'lifecycle-b')
    if (!idA || !idB || idA === idB) return `invalid save ids (${idA}, ${idB})`
    await page.evaluate(id => { window.ChemLabDynamicLab.startGuided(id) }, guidedIds[3 % guidedIds.length])
    await page.waitForTimeout(100)
    for (const id of [idA, idB, idA]) {
      await page.evaluate(id => window.ChemLabDynamicLab.load(id), id)
      await page.waitForTimeout(150)
      const a = await loopAdvances()
      if (!a.ok || errors.length) return `load(${id}): ${a.note || errors[0]}`
    }
  })

  // 4. Reset, undo after reset, then other guided lab
  await run('4. reset, undo after reset, then other guided lab', async () => {
    await page.evaluate(id => { window.ChemLabDynamicLab.startGuided(id) }, guidedIds[0])
    await page.waitForTimeout(100)
    await page.evaluate(() => window.ChemLabDynamicLab.dispatch({ type: 'add', equipmentType: 'flask', x: 180, y: 0 }))
    await frames()
    await page.evaluate(() => window.ChemLabDynamicLab.reset())
    await page.waitForTimeout(150)
    let a = await loopAdvances()
    if (!a.ok || errors.length) return `after reset: ${a.note || errors[0]}`
    await page.evaluate(() => window.ChemLabDynamicLab.undo())
    await page.waitForTimeout(150)
    a = await loopAdvances()
    if (!a.ok || errors.length) return `after undo: ${a.note || errors[0]}`
    await page.evaluate(id => { window.ChemLabDynamicLab.startGuided(id) }, guidedIds[3 % guidedIds.length])
    await page.waitForTimeout(150)
  })

  // 5. 20 toggle3d cycles while switching benches: canvas & DOM counts must not grow steadily
  await run('5. 20 toggle3d cycles while switching benches', async () => {
    const canvases = []
    const doms = []
    for (let i = 0; i < 20; i += 1) {
      await page.evaluate(async () => { if (window.ChemLabDynamicLab.is3d()) await window.ChemLabDynamicLab.toggle3d() })
      await page.evaluate(id => { window.ChemLabDynamicLab.startGuided(id) }, guidedIds[i % guidedIds.length])
      await page.evaluate(async () => { if (!window.ChemLabDynamicLab.is3d()) await window.ChemLabDynamicLab.toggle3d() })
      await frames()
      const m = await page.evaluate(() => ({ c: document.querySelectorAll('canvas').length, d: document.querySelectorAll('*').length }))
      canvases.push(m.c)
      doms.push(m.d)
      if (errors.some(e => !/too many active webgl|context already lost/i.test(e))) return `cycle ${i + 1}: ${errors.find(e => !/too many active webgl|context already lost/i.test(e))}`
    }
    // The view in use must still have a working WebGL context. (WebKit prints a "too many contexts" warning while
    // already released ones await garbage collection; what matters is that the live view is not the one lost.)
    const lost = await page.evaluate(() => { const c = document.querySelector('.dlab-3d canvas'); const gl = c.getContext('webgl2') || c.getContext('webgl'); return !gl || gl.isContextLost() })
    if (lost) return 'the live 3D context was lost'
    errors.splice(0, errors.length, ...errors.filter(e => !/too many active webgl|context already lost/i.test(e)))
    const avg = a => a.reduce((s, x) => s + x, 0) / a.length
    const earlyC = Math.max(...canvases.slice(0, 10)), lateC = Math.max(...canvases.slice(10))
    const earlyD = avg(doms.slice(5, 10)), lateD = avg(doms.slice(15))
    if (lateC > earlyC || canvases.at(-1) > canvases[0]) return `canvas count grew (${canvases[0]} -> ${canvases.at(-1)})`
    if (lateD - earlyD > 5) return `DOM node count grew (${earlyD.toFixed(1)} -> ${lateD.toFixed(1)})`
  })

  // 6. Reload page with **/*.glb delaying 1500 ms, switch benches during load
  await run('6. reload with delayed GLB (1500 ms) + bench switches', async () => {
    const handler = async route => {
      await new Promise(r => setTimeout(r, 1500))
      try { await route.continue() } catch {}
    }
    await page.route('**/*.glb', handler)
    try {
      await page.reload()
      await open3d()
      for (const id of guidedIds) {
        await page.evaluate(id => { window.ChemLabDynamicLab.startGuided(id) }, id)
        await page.waitForTimeout(200)
      }
      await page.waitForTimeout(1800)
    }
    finally {
      await page.unroute('**/*.glb', handler)
    }
  })

  // 7. Reload page with **/*.glb aborted (fallback; ignore expected network console errors)
  await run('7. reload with aborted GLB fallback + bench switches', async () => {
    const handler = route => route.abort()
    await page.route('**/*.glb', handler)
    try {
      await page.reload()
      await open3d()
      for (const id of guidedIds) {
        await page.evaluate(id => { window.ChemLabDynamicLab.startGuided(id) }, id)
        await page.waitForTimeout(150)
      }
      await page.waitForTimeout(300)
    }
    finally {
      await page.unroute('**/*.glb', handler)
    }
  }, { allowNetErrors: true })

  // 8. A double press while the 3D chunk is still loading must give one view, not two
  await run('8. double toggle while the 3D chunk loads', async () => {
    await page.route(/render3d.*\.js/, async route => { await new Promise(r => setTimeout(r, 1200)); await route.continue() })
    await page.reload()
    await page.waitForFunction(() => window.ChemLabDynamicLab?.ready)
    await page.evaluate(() => Promise.all([window.ChemLabDynamicLab.toggle3d(), window.ChemLabDynamicLab.toggle3d()]))
    const n = await page.locator('.dlab-3d canvas').count()
    if (n !== 1) return `${n} 3D canvases`
  })

  // 9. An error inside the 3D drawing falls back to 2D; the simulation keeps running
  await run('9. 3D drawing error falls back to 2D', async () => {
    await page.reload()
    await open3d()
    await page.evaluate(() => { window.ChemLabDynamicLab.startGuided('acid-base') }) // a bench with liquid: its texture is drawn every frame
    await frames()
    await page.evaluate(([w, h]) => {
      const get = HTMLCanvasElement.prototype.getContext
      let thrown = false
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        if (!thrown && type === '2d' && this.width === w && this.height === h) { thrown = true; throw new Error('injected 3D failure') }
        return get.call(this, type, ...rest)
      }
      window.ChemLabDynamicLab.state.paused = false
    }, [GW, GH])
    try { await page.waitForFunction(() => !window.ChemLabDynamicLab.is3d(), null, { timeout: 5000 }) }
    catch {
      return page.evaluate(async () => { const d = window.ChemLabDynamicLab; const t = d.state.t; await new Promise(r => setTimeout(r, 500)); return `no fallback: dt=${d.state.t - t} paused=${d.state.paused} hidden=${document.hidden} focus=${document.hasFocus()} guided=${d.guided()?.id} objects=${d.state.objects.map(o => o.type).join(',')} canvas3d=${document.querySelectorAll('.dlab-3d canvas').length}` })
    }
    if (!errors.some(e => e.includes('3D view failed'))) return 'fallback not reported'
    errors.length = 0
    await page.evaluate(() => window.ChemLabDynamicLab.toggle3d())
  })

  // 10. "Lay out again" after another bench was loaded must not remove that bench's objects (ids are reused)
  await run('10. lay out again after loading another bench', async () => {
    const lost = await page.evaluate(async expId => {
      const d = window.ChemLabDynamicLab
      const bench = () => d.state.objects.map(o => `${o.id}:${o.type}`)
      d.startGuided('acid-base')
      for (let i = 0; i < 12; i += 1) d.dispatch({ type: 'add', equipmentType: 'testTube', x: 40 + i * 30, y: 0 }) // ids that overlap the laid-out ones
      const saved = await d.save('lifecycle-laid')
      const id = saved?.id || (await d.list()).find(x => x.name === 'lifecycle-laid').id
      d.startGuided('acid-base') // a small bench again: the laid-out objects get low ids
      d.layOut(expId)
      await d.load(id)
      const before = bench()
      d.layOut(expId)
      return before.filter(x => !bench().includes(x))
    }, expIds[0])
    if (lost.length) return `removed from the loaded bench: ${lost.join(' ')}`
  })
}
finally {
  await browser.close()
  await server.close()
}

console.log(`${total - failed}/${total} passed (${engine})`)
process.exitCode = failed ? 1 : 0
