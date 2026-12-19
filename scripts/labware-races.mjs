// Browser race & resilience tests for Blender labware loading in 3D view.
// Usage: node scripts/labware-races.mjs <distDir>
import assert from 'node:assert/strict'
import path from 'node:path'
import { preview } from 'vite'
import { chromium } from 'playwright-core'
import { EXPERIMENTS } from '../src/dlab/data/experiments.js'

const dist = path.resolve(process.argv[2] || 'dist')
const GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
const CONCURRENCY = 3
const IGNORED_CONSOLE = /api\/|404|X4122|ERR_FAILED|Failed to load resource|GL Driver|software|Service Worker/i

function delayRoute(ms, { onRequest, onFulfill } = {}) {
  const timers = new Set()
  const handler = async route => {
    const url = route.request().url()
    onRequest?.(url)
    await new Promise(resolve => {
      const t = setTimeout(() => { timers.delete(t); resolve() }, ms)
      t.unref?.()
      timers.add(t)
    })
    try {
      await route.continue()
      onFulfill?.(url)
    }
    catch {}
  }
  handler.cancel = () => { for (const t of timers) clearTimeout(t); timers.clear() }
  return handler
}

async function waitUntil(pred, timeoutMs = 8000, stepMs = 40) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    if (pred()) return
    await new Promise(r => setTimeout(r, stepMs))
  }
  assert.ok(pred(), `timed out after ${timeoutMs} ms`)
}

async function open(browser, baseUrl, { route } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => {
    if (['error', 'warning'].includes(m.type()) && !IGNORED_CONSOLE.test(m.text())) errors.push(m.text())
  })
  if (route) await page.route('**/*.glb', route)
  await page.addInitScript(() => { try { localStorage.setItem('chemlab-dlab-onboarded', '1') } catch {} })
  await page.goto(`${baseUrl}#dlab`)
  await page.waitForFunction(() => window.ChemLabDynamicLab?.ready)
  const run = (fn, arg) => page.evaluate(([f, a]) => new Function('L', 'a', `return (${f})(L, a)`)(window.ChemLabDynamicLab, a), [fn.toString(), arg])
  return {
    page,
    run,
    errors,
    close: async () => {
      route?.cancel?.()
      await ctx.close()
    }
  }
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

const waitFrames = (page, n = 2) => page.evaluate(k => new Promise(done => {
  const step = rem => (rem <= 0 ? done() : requestAnimationFrame(() => step(rem - 1)))
  step(k)
}), n)

const glbResources = page => page.evaluate(() =>
  performance.getEntriesByType('resource')
    .filter(e => /\.glb/.test(e.name))
    .map(e => ({ name: e.name.split('/').pop(), duration: Math.round(e.duration), size: e.decodedBodySize }))
)

async function assertHealthy3d(page, run, errors) {
  assert.equal(await run(L => L.is3d()), true, 'expected 3D view active')
  const okCanvas = await page.evaluate(() => document.querySelectorAll('.dlab-3d canvas').length === 1 && !document.querySelector('.is-context-lost'))
  assert.equal(okCanvas, true, 'expected 1 healthy WebGL canvas')
  assert.deepEqual(errors, [], `unexpected page/console errors: ${errors.join(' | ')}`)
}

async function pickAt(page, run, x, y) {
  const p = await run((L, pt) => L.worldToScreen3d(...pt), [x, y])
  assert.ok(p && Number.isFinite(p.x) && Number.isFinite(p.y), 'worldToScreen3d returned valid coordinates')
  await run(L => L.select(null))
  await page.evaluate(pt => document.querySelector('.dlab-3d canvas').dispatchEvent(new MouseEvent('click', { clientX: pt.x, clientY: pt.y, bubbles: true })), p)
  await page.waitForTimeout(60)
  return run(L => L.selected())
}

// Pick 5 real experiment IDs from src/dlab/data/experiments.js covering distinct labware setups.
const EXP_IDS = (() => {
  const picked = []
  for (const pred of [
    e => e.setup.vessels.some(v => v.type === 'beaker100'),
    e => e.setup.vessels.some(v => v.type === 'beaker250'),
    e => e.setup.vessels.some(v => v.type === 'testTube'),
    e => (e.setup.tools || []).includes('tongs'),
    e => e.setup.vessels.length >= 2
  ]) {
    const exp = EXPERIMENTS.find(e => !picked.includes(e.id) && pred(e))
    if (exp) picked.push(exp.id)
  }
  return picked
})()

const SCENARIOS = [
  {
    name: 'slow-files',
    async run(browser, url) {
      const requested = []
      const fulfilled = []
      const route = delayRoute(1500, { onRequest: u => requested.push(u), onFulfill: u => fulfilled.push(u) })
      const { page, run, errors, close } = await open(browser, url, { route })
      try {
        await run(lay, { A: ['beaker100', 220, [['cuso4', 50]]], T: ['testTube', 320, [['cuso4', 8]]], N: ['beaker100', 420, [['cuso4', 40]], 'fe'] })
        await page.waitForFunction(() => Boolean(window.ChemLabDynamicLab.state.objects.find(o => o.type === 'solid')?.in))
        await run(L => { L.state.paused = true })

        const t0 = Date.now()
        await run(L => L.toggle3d())
        const openMs = Date.now() - t0
        assert.ok(openMs < 3000, `3D took ${openMs} ms to open (limit 3000 ms)`)
        assert.equal(await run(L => L.is3d()), true)
        assert.equal(fulfilled.length, 0, 'GLBs should still be in flight right after opening 3D')

        // UI stays usable while models are still downloading.
        const added = await run(L => L.dispatch({ type: 'add', equipmentType: 'flask', x: 520, y: 0 }))
        assert.equal(added.ok, true, 'dispatch add flask while loading')
        await run((L, id) => L.select(id), added.id)
        assert.equal(await run(L => L.selected()), added.id)
        const pt = await run(L => L.worldToScreen3d(520, 40))
        assert.ok(pt && Number.isFinite(pt.x) && Number.isFinite(pt.y))

        // Models arrive later without errors.
        await waitUntil(() => fulfilled.length >= 4, 8000)
        await page.waitForFunction(() => performance.getEntriesByType('resource').filter(e => /\.glb/.test(e.name)).length >= 4, { timeout: 8000 })
        await page.waitForTimeout(300)
        await waitFrames(page, 2)

        const glbs = await glbResources(page)
        for (const model of ['beaker100', 'testTube', 'nail', 'flask']) {
          const hit = glbs.find(g => g.name.toLowerCase().includes(model.toLowerCase()))
          assert.ok(hit, `expected ${model} GLB to finish loading`)
          assert.ok(hit.size > 4096, `${model} GLB size ${hit.size}`)
        }
        assert.equal(await run(L => L.state.objects.length), 5)
        await assertHealthy3d(page, run, errors)
      }
      finally { await close() }
    }
  },
  {
    name: 'remove-while-loading',
    async run(browser, url) {
      const requested = []
      const fulfilled = []
      const route = delayRoute(1500, { onRequest: u => requested.push(u), onFulfill: u => fulfilled.push(u) })
      const { page, run, errors, close } = await open(browser, url, { route })
      try {
        const ids = await run(lay, { A: ['beaker100', 220, [['cuso4', 40]]], B: ['flask', 340], C: ['cylinder', 440] })
        await run(L => L.toggle3d())
        await waitUntil(() => requested.length >= 3, 4000)
        assert.equal(fulfilled.length, 0, 'loads should still be pending before removal')

        await run((L, i) => {
          L.dispatch({ type: 'remove', id: i.B })
          L.dispatch({ type: 'remove', id: i.C })
        }, ids)
        assert.equal(await run(L => L.state.objects.length), 1)

        await waitUntil(() => fulfilled.length >= 3, 8000)
        await page.waitForTimeout(300)
        await waitFrames(page, 2)

        const remaining = await run(L => L.state.objects.map(o => o.id))
        assert.deepEqual(remaining, [ids.A])
        await assertHealthy3d(page, run, errors)
      }
      finally { await close() }
    }
  },
  {
    name: 'reset-while-loading',
    async run(browser, url) {
      const requested = []
      const fulfilled = []
      const route = delayRoute(1500, { onRequest: u => requested.push(u), onFulfill: u => fulfilled.push(u) })
      const { page, run, errors, close } = await open(browser, url, { route })
      try {
        const ids = await run(lay, { A: ['beaker100', 200, [['cuso4', 50]]], B: ['testTube', 300, [['cuso4', 8]]], N: ['beaker100', 400, [['cuso4', 40]], 'fe'] })
        await page.waitForFunction(() => Boolean(window.ChemLabDynamicLab.state.objects.find(o => o.type === 'solid')?.in))
        await run(L => { L.state.paused = true; L.markInitial() })
        await run((L, i) => {
          L.dispatch({ type: 'add', equipmentType: 'cylinder', x: 500, y: 0 })
          L.dispatch({ type: 'move', id: i.A, x: 250, y: 0 })
        }, ids)

        await run(L => L.toggle3d())
        await waitUntil(() => requested.length >= 4, 4000)
        assert.equal(fulfilled.length, 0, 'loads should still be pending before reset')

        await run(L => L.reset())
        await waitUntil(() => fulfilled.length >= requested.length, 8000)
        await page.waitForTimeout(300)
        await waitFrames(page, 2)

        const check = await run((L, i) => {
          const A = L.state.objects.find(o => o.id === i.A)
          return {
            count: L.state.objects.length,
            ax: A?.x,
            vol: A ? +L.describe(i.A).volumeML.toFixed(1) : null,
            hasCylinder: L.state.objects.some(o => o.type === 'cylinder')
          }
        }, ids)
        assert.equal(check.count, 4)
        assert.ok(Math.abs(check.ax - 200) < 1, `expected A.x ~200, got ${check.ax}`)
        assert.ok(Math.abs(check.vol - 50) < 0.5, `expected A vol ~50, got ${check.vol}`)
        assert.equal(check.hasCylinder, false)
        await assertHealthy3d(page, run, errors)
      }
      finally { await close() }
    }
  },
  {
    name: 'switch-3d-2d-3d-while-loading',
    async run(browser, url) {
      const requested = []
      const fulfilled = []
      const route = delayRoute(1500, { onRequest: u => requested.push(u), onFulfill: u => fulfilled.push(u) })
      const { page, run, errors, close } = await open(browser, url, { route })
      try {
        await run(lay, { A: ['beaker100', 220, [['cuso4', 40]]], B: ['beaker250', 340, [['hcl', 80]]], C: ['cylinder', 450] })
        await run(L => L.toggle3d())
        await waitUntil(() => requested.length >= 3, 4000)
        assert.equal(fulfilled.length, 0, 'first view loads should still be pending')

        // Switch 3D -> 2D while loads are in flight, then back to 3D.
        await run(L => L.toggle3d())
        assert.equal(await run(L => L.is3d()), false)
        await page.waitForTimeout(100)
        await run(L => L.toggle3d())
        assert.equal(await run(L => L.is3d()), true)

        await waitUntil(() => fulfilled.length >= 3, 8000)
        await page.waitForTimeout(100) // allow any second-view fetches queued behind view 1 to register
        await waitUntil(() => fulfilled.length >= requested.length, 8000)
        await page.waitForTimeout(350)
        await waitFrames(page, 2)

        assert.equal(await run(L => L.state.objects.length), 3)
        await assertHealthy3d(page, run, errors)
      }
      finally { await close() }
    }
  },
  {
    name: 'layout-experiments-in-3d',
    async run(browser, url) {
      assert.equal(EXP_IDS.length, 5, 'expected 5 real experiment IDs from EXPERIMENTS')
      const route = delayRoute(250)
      const { page, run, errors, close } = await open(browser, url, { route })
      try {
        await run(lay, {})
        await run(L => L.toggle3d())
        for (const id of [...EXP_IDS, EXP_IDS[0]]) {
          const ok = await run((L, expId) => L.layOut(expId), id)
          assert.equal(ok, true, `layOut(${id}) returned true`)
          await page.waitForTimeout(80)
        }
        await page.waitForTimeout(600)
        await waitFrames(page, 2)

        const count = await run(L => L.state.objects.length)
        assert.ok(count >= 8, `expected laid-out objects on bench, got ${count}`)
        await assertHealthy3d(page, run, errors)
      }
      finally { await close() }
    }
  },
  {
    name: 'ten-3d-cycles',
    async run(browser, url) {
      const { page, run, errors, close } = await open(browser, url)
      try {
        await run(lay, {
          B1: ['beaker100', 180, [['cuso4', 40]], 'fe'],
          B2: ['beaker250', 270, [['hcl', 80]]],
          T: ['testTube', 350, [['cuso4', 8]]],
          F: ['flask', 420],
          C: ['cylinder', 500]
        })
        await page.waitForFunction(() => Boolean(window.ChemLabDynamicLab.state.objects.find(o => o.type === 'solid')?.in))
        await run(L => { L.state.paused = true })

        for (let i = 0; i < 10; i += 1) {
          await run(L => L.toggle3d())
          assert.equal(await run(L => L.is3d()), true, `cycle ${i + 1} open`)
          await page.waitForTimeout(i % 2 === 0 ? 100 : 20)
          await run(L => L.toggle3d())
          assert.equal(await run(L => L.is3d()), false, `cycle ${i + 1} close`)
        }

        await run(L => L.toggle3d())
        await page.waitForTimeout(400)
        await waitFrames(page, 2)
        assert.equal(await run(L => L.state.objects.length), 6)
        await assertHealthy3d(page, run, errors)
      }
      finally { await close() }
    }
  },
  {
    name: 'six-beakers-one-download',
    async run(browser, url) {
      const counts = { view1: 0, view2: 0 }
      let phase = 'view1'
      const route = async r => {
        if (/beaker100/i.test(r.request().url())) counts[phase] += 1
        try {
          const res = await r.fetch()
          await r.fulfill({ response: res, headers: { ...res.headers(), 'cache-control': 'no-store' } })
        }
        catch {}
      }
      const { page, run, errors, close } = await open(browser, url, { route })
      try {
        const spec = {}
        for (let i = 0; i < 6; i += 1) spec[`b${i}`] = ['beaker100', 120 + i * 75, [['cuso4', 40]]]
        await run(lay, spec)

        await run(L => L.toggle3d())
        await page.waitForFunction(() => performance.getEntriesByType('resource').some(e => /beaker100.*\.glb/i.test(e.name)), { timeout: 6000 })
        await page.waitForTimeout(300)
        await waitFrames(page, 2)
        assert.equal(counts.view1, 1, `view 1 downloaded beaker100 ${counts.view1} times (expected 1)`)

        // Reopen 3D: again exactly one download for all 6 identical beakers.
        await run(L => L.toggle3d())
        phase = 'view2'
        await run(L => L.toggle3d())
        await waitUntil(() => counts.view2 >= 1, 6000)
        await page.waitForTimeout(300)
        await waitFrames(page, 2)
        assert.equal(counts.view2, 1, `view 2 downloaded beaker100 ${counts.view2} times (expected 1)`)

        assert.equal(await run(L => L.state.objects.length), 6)
        await assertHealthy3d(page, run, errors)
      }
      finally { await close() }
    }
  },
  {
    name: 'corrupt-glb-fallback',
    async run(browser, url) {
      let mode = 'corrupt'
      let corruptHits = 0
      let abortHits = 0
      const route = async r => {
        if (mode === 'corrupt') {
          corruptHits += 1
          await r.fulfill({
            status: 200,
            contentType: 'model/gltf-binary',
            headers: { 'cache-control': 'no-store' },
            body: Buffer.from('corrupt-glb-garbage-bytes-0123456789')
          }).catch(() => {})
          return
        }
        abortHits += 1
        await r.abort().catch(() => {})
      }
      const { page, run, errors, close } = await open(browser, url, { route })
      try {
        const ids = await run(lay, {
          B: ['beaker100', 220, [['cuso4', 40]]],
          B2: ['beaker250', 310],
          T: ['testTube', 380],
          F: ['flask', 440],
          C: ['cylinder', 510],
          N: ['beaker100', 580, [['cuso4', 40]], 'fe']
        })
        await page.waitForFunction(() => Boolean(window.ChemLabDynamicLab.state.objects.find(o => o.type === 'solid')?.in))
        await run(L => { L.state.paused = true })

        // Corrupt GLB bytes: falls back to procedural geometry with zero errors and working picks.
        await run(L => L.toggle3d())
        await waitUntil(() => corruptHits >= 6, 6000)
        await page.waitForTimeout(400)
        await waitFrames(page, 2)
        assert.equal(await pickAt(page, run, 220, 35), ids.B, 'procedural beaker pick works after corrupt GLB')
        await assertHealthy3d(page, run, errors)

        // Aborted GLB fetches: falls back cleanly as well.
        await run(L => L.toggle3d())
        mode = 'abort'
        await run(L => L.toggle3d())
        await waitUntil(() => abortHits >= 6, 6000)
        await page.waitForTimeout(400)
        await waitFrames(page, 2)
        assert.equal(await pickAt(page, run, 220, 35), ids.B, 'procedural beaker pick works after aborted GLB')
        await assertHealthy3d(page, run, errors)
      }
      finally { await close() }
    }
  },
  {
    name: 'save-load-in-3d',
    async run(browser, url) {
      const { page, run, errors, close } = await open(browser, url)
      try {
        const ids = await run(lay, {
          B1: ['beaker100', 200, [['cuso4', 60]], 'fe'],
          B2: ['beaker250', 300, [['hcl', 80]]],
          F: ['flask', 400, [['naoh', 40]]],
          C: ['cylinder', 480, [['water', 25]]],
          T: ['testTube', 540, [['cuso4', 8]]]
        })
        await page.waitForFunction(() => Boolean(window.ChemLabDynamicLab.state.objects.find(o => o.type === 'solid')?.in))
        await run(L => { L.state.paused = true })
        await run(L => L.toggle3d())
        await page.waitForTimeout(500)
        await waitFrames(page, 2)

        const snap = () => run(L => ({
          is3d: L.is3d(),
          objects: L.state.objects.map(o => ({
            id: o.id,
            type: o.type,
            x: Math.round(o.x),
            y: Math.round(o.y),
            in: o.in || null,
            vol: o.contents ? +L.describe(o.id).volumeML.toFixed(1) : null
          }))
        }))
        const before = await snap()
        const saved = await run(L => L.save('race-save-3d'))
        assert.ok(saved?.id, 'save returned an id')
        const listed = await run(L => L.list())
        assert.ok(listed.some(x => x.id === saved.id), 'saved experiment appears in list()')

        // Mutate bench in 3D (both modifying existing objects and removing/adding others).
        await run((L, i) => {
          const nail = L.state.objects.find(o => o.type === 'solid')
          for (const id of [i.F, i.C, i.T, nail?.id].filter(Boolean)) L.dispatch({ type: 'remove', id })
          L.dispatch({ type: 'move', id: i.B1, x: 120, y: 0 })
          L.dispatch({ type: 'add', equipmentType: 'beaker100', x: 600, y: 0 })
        }, ids)
        await page.waitForTimeout(150)
        assert.equal(await run(L => L.state.objects.length), 3)

        // Load while still in 3D: state is restored and 3D stays healthy.
        const loaded = await run((L, id) => L.load(id), saved.id)
        assert.equal(loaded, true)
        await page.waitForTimeout(400)
        await waitFrames(page, 2)

        const after = await snap()
        assert.equal(after.is3d, true)
        assert.deepEqual(after.objects, before.objects)
        await assertHealthy3d(page, run, errors)
      }
      finally { await close() }
    }
  }
]

const server = await preview({ build: { outDir: dist }, preview: { port: 5300 + Math.floor(Math.random() * 600) }, logLevel: 'silent' })
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: GPU })
const results = new Array(SCENARIOS.length)
const tStart = Date.now()

try {
  const url = server.resolvedUrls.local[0]
  let next = 0
  const worker = async () => {
    while (next < SCENARIOS.length) {
      const idx = next++
      const sc = SCENARIOS[idx]
      const t0 = Date.now()
      try {
        await sc.run(browser, url)
        results[idx] = { name: sc.name, pass: true, ms: Date.now() - t0 }
      }
      catch (err) {
        results[idx] = { name: sc.name, pass: false, ms: Date.now() - t0, detail: err?.stack?.split('\n')[0] || String(err) }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, SCENARIOS.length) }, worker))
}
finally {
  await browser.close()
  await server.close()
}

for (const r of results) {
  if (r.pass) console.log(`PASS ${r.name} (${r.ms} ms)`)
  else console.log(`FAIL ${r.name} (${r.ms} ms): ${r.detail}`)
}
const totalMs = Date.now() - tStart
const failed = results.filter(r => !r.pass).length
console.log(`Total: ${results.length - failed}/${results.length} passed in ${(totalMs / 1000).toFixed(1)} s`)
if (failed) process.exit(1)
