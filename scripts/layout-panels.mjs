// Panel & focus-layout E2E tests for ChemLab Dynamic Lab.
// Usage: [CHEMLAB_BROWSER=chromium|firefox|webkit] node scripts/layout-panels.mjs
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { chromium, firefox, webkit } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const browserName = (process.env.CHEMLAB_BROWSER || 'chromium').toLowerCase()
const launcher = { chromium, firefox, webkit }[browserName]
if (!launcher) { console.error(`Unsupported browser "${browserName}"`); process.exit(1) }

const server = await preview({ root, preview: { port: 4417 + Math.floor(Math.random() * 400), strictPort: false }, logLevel: 'silent' })
const base = server.resolvedUrls.local[0]
const browser = await launcher.launch(browserName === 'chromium' ? { headless: true, channel: 'chrome' } : { headless: true })

const raf2 = p => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
const drawers = p => p.evaluate(() => { const h = document.querySelector('.dlab'); return { lib: h.classList.contains('dlab--show-lib'), side: h.classList.contains('dlab--show-side'), focus: h.classList.contains('dlab--focus') } })
const usableWidth = p => p.evaluate(() => {
  const s = document.querySelector('.dlab-stage').getBoundingClientRect(), l = document.querySelector('.dlab-lib'), r = document.querySelector('.dlab-side')
  return Math.round(s.width - (l.offsetParent ? l.getBoundingClientRect().right - s.left : 0) - (r.offsetParent ? s.right - r.getBoundingClientRect().left : 0))
})
const snap = p => p.evaluate(() => {
  const L = window.ChemLabDynamicLab
  return { selected: L.selected(), objects: L.state.objects.map(o => ({ id: o.id, type: o.type, reagent: o.reagent || null, d: o.contents ? (({ volumeML, liquids, dissolved, precipitates, indicators }) => ({ volumeML, liquids, dissolved, precipitates, indicators }))(L.describe(o.id)) : null })) }
})
const coversViewport = p => p.evaluate(() => { const r = document.querySelector('.dlab').getBoundingClientRect(); return r.left <= 1 && r.top <= 1 && r.right >= window.innerWidth - 1 && r.bottom >= window.innerHeight - 1 })
const waitReady = p => p.waitForFunction(() => window.ChemLabDynamicLab?.ready, null, { timeout: 30000 })

const results = []
async function runCase(name, fn, viewport = { width: 1366, height: 768 }) {
  const context = await browser.newContext({ viewport })
  await context.addInitScript(() => { try { localStorage.setItem('chemlab-dlab-onboarded', '1') } catch {} })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error' && !/api\/chat|404/.test(m.text())) errors.push(m.text()) })
  try {
    await page.goto(`${base}#lab`); await waitReady(page); await raf2(page)
    await fn(page, errors)
    assert.equal(errors.length, 0, `errors: ${errors.join(' | ')}`)
    results.push({ name, pass: true }); console.log(`PASS  ${name}`)
  }
  catch (err) {
    results.push({ name, pass: false })
    console.log(`FAIL  ${name}\n      ${String(err?.message || err).slice(0, 400)}`)
  }
  finally { await context.close() }
}

try {
  await runCase('1. drawer toggle widens usable bench and preserves state', async page => {
    await page.evaluate(() => {
      const L = window.ChemLabDynamicLab, c = L.state.objects.find(o => o.type === 'beaker100')
      L.dispatch({ type: 'addReagentTo', id: c.id, reagent: 'cuso4', mL: 25 }, { confirmed: true })
      L.select(c.id)
    })
    const s0 = await snap(page), wLib = await usableWidth(page)
    await page.locator('[data-close="lib"]').click(); await raf2(page)
    const wNone = await usableWidth(page)
    assert.ok(wNone > wLib + 100, `closing lib widens bench (${wLib} -> ${wNone})`)
    assert.deepEqual(await snap(page), s0)
    await page.locator('[data-hd="side"]').click(); await raf2(page)
    const wSide = await usableWidth(page)
    assert.ok(wSide < wNone - 100, `opening side narrows bench (${wNone} -> ${wSide})`); assert.deepEqual(await snap(page), s0)
    await page.locator('[data-close="side"]').click(); await raf2(page); assert.equal(await usableWidth(page), wNone)
    await page.locator('[data-hd="lib"]').click(); await raf2(page); assert.equal(await usableWidth(page), wLib)
    assert.deepEqual(await snap(page), s0)
  })

  await runCase('2. library search text survives close and reopen', async page => {
    await page.locator('.dlab-search').fill('CuSO4'); assert.ok((await page.locator('.dlab-lib-item').count()) > 0)
    await page.locator('[data-close="lib"]').click(); assert.equal(await page.locator('.dlab-lib').isVisible(), false)
    await page.locator('[data-hd="lib"]').click(); assert.equal(await page.locator('.dlab-lib').isVisible(), true)
    assert.equal(await page.locator('.dlab-search').inputValue(), 'CuSO4'); assert.equal(await page.locator('.dlab-lib-count').isVisible(), true)
  })

  await runCase('3. focus button, T and Escape restore drawers, keep state, advance reaction', async page => {
    const cid = await page.evaluate(() => {
      const L = window.ChemLabDynamicLab, c = L.state.objects.find(o => o.type === 'beaker100')
      L.dispatch({ type: 'addReagentTo', id: c.id, reagent: 'hcl', mL: 25 }, { confirmed: true })
      L.select(c.id); return c.id
    })
    const s0 = await snap(page)
    await page.locator('[data-hd="focus"]').click(); await raf2(page)
    assert.deepEqual(await drawers(page), { lib: false, side: false, focus: true })
    assert.equal(await coversViewport(page), true)
    assert.deepEqual(await snap(page), s0)
    await page.locator('[data-hd="focus"]').focus(); await page.keyboard.press('Escape'); await raf2(page)
    assert.deepEqual(await drawers(page), { lib: true, side: false, focus: false })
    assert.deepEqual(await snap(page), s0)

    await page.locator('[data-hd="side"]').click()
    await page.locator('.dlab-canvas').focus(); await page.keyboard.press('t'); await raf2(page)
    assert.deepEqual(await drawers(page), { lib: false, side: false, focus: true })
    const t0 = await page.evaluate(id => {
      const L = window.ChemLabDynamicLab, c = L.state.objects.find(o => o.id === id)
      const t = L.dispatch({ type: 'add', equipmentType: 'tongs', x: c.x, y: 10 }).id
      L.dispatch({ type: 'pick', tool: t, reagent: 'caco3', massG: 1 })
      L.dispatch({ type: 'release', tool: t })
      return L.state.t
    }, cid)
    await page.waitForFunction(([id, t]) => window.ChemLabDynamicLab.state.t > t + 0.15 && (window.ChemLabDynamicLab.describe(id).gasReleased.CO2 || 0) > 0, [cid, t0], { timeout: 10000 })
    await page.locator('.dlab-canvas').focus(); await page.keyboard.press('t'); await raf2(page)
    assert.deepEqual(await drawers(page), { lib: true, side: true, focus: false })
  })

  await runCase('4. rapid toggling 30 times keeps one canvas and zero errors', async page => {
    const focusBtn = page.locator('[data-hd="focus"]')
    for (let i = 0; i < 30; i += 1) await focusBtn.click()
    await raf2(page)
    const c = await page.evaluate(() => ({ bench: document.querySelectorAll('.dlab-canvas').length, visible: [...document.querySelectorAll('.dlab-stage canvas')].filter(x => x.offsetParent !== null).length }))
    assert.deepEqual(c, { bench: 1, visible: 1 })
  })

  await runCase('5. closed drawers never receive Tab focus', async page => {
    await page.locator('[data-close="lib"]').click()
    await page.locator('.dlab-header button').first().focus()
    for (let i = 0; i < 45; i += 1) {
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('.dlab-lib, .dlab-side'))), false, `Tab ${i + 1} hit closed drawer`)
    }
  })

  await runCase('6. resize 1920 -> 390 -> 1366 in focus mode stays usable and exits cleanly', async page => {
    await page.locator('[data-hd="focus"]').click(); await raf2(page)
    assert.equal(await coversViewport(page), true)
    await page.setViewportSize({ width: 390, height: 844 }); await raf2(page)
    assert.equal(await coversViewport(page), true)
    await page.locator('[data-tb="play"]').click()
    assert.equal(await page.evaluate(() => window.ChemLabDynamicLab.state.paused), true)
    await page.locator('[data-tb="play"]').click()
    await page.setViewportSize({ width: 1366, height: 768 }); await raf2(page)
    assert.equal(await coversViewport(page), true)
    await page.locator('[data-hd="focus"]').click(); await raf2(page)
    assert.deepEqual(await drawers(page), { lib: true, side: false, focus: false })
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dlab-focus-lock')), false)
  }, { width: 1920, height: 1080 })

  await runCase('7. drawer choice persists across reload; corrupt localStorage ignored', async page => {
    await page.locator('[data-close="lib"]').click(); await page.locator('[data-hd="side"]').click()
    await page.reload(); await waitReady(page)
    assert.deepEqual(await drawers(page), { lib: false, side: true, focus: false })
    await page.evaluate(() => localStorage.setItem('chemlab-dlab-panels', '{corrupt json'))
    await page.reload(); await waitReady(page)
    assert.deepEqual(await drawers(page), { lib: true, side: false, focus: false })
  })

  await runCase('8. leaving #lab in focus mode removes page scroll lock', async page => {
    await page.locator('[data-hd="focus"]').click(); await raf2(page)
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dlab-focus-lock')), true)
    await page.evaluate(() => { window.location.hash = '#home' })
    await page.waitForFunction(() => document.documentElement.dataset.chemlabView === 'home', null, { timeout: 10000 })
    const lock = await page.evaluate(() => ({ cls: document.documentElement.classList.contains('dlab-focus-lock'), focus: document.querySelector('.dlab').classList.contains('dlab--focus'), ov: getComputedStyle(document.documentElement).overflowY }))
    assert.equal(lock.cls, false); assert.equal(lock.focus, false); assert.notEqual(lock.ov, 'hidden')
  })

  await runCase('9. 3D view with models loading + immediate focus toggle keeps one WebGL canvas & objects', async page => {
    const ids0 = await page.evaluate(() => window.ChemLabDynamicLab.state.objects.map(o => o.id))
    await page.locator('[data-hd="view3d"]').click(); await page.locator('[data-hd="focus"]').click()
    await page.waitForFunction(() => window.ChemLabDynamicLab?.is3d(), null, { timeout: 25000 })
    await page.waitForTimeout(400)
    const info = await page.evaluate(() => ({ focus: document.querySelector('.dlab').classList.contains('dlab--focus'), gl: document.querySelectorAll('.dlab-3d canvas').length, w: document.querySelector('.dlab-3d canvas')?.getBoundingClientRect().width || 0, ids: window.ChemLabDynamicLab.state.objects.map(o => o.id) }))
    assert.equal(info.focus, true); assert.equal(info.gl, 1); assert.ok(info.w > 200); assert.deepEqual(info.ids, ids0)
  })

  await runCase('10. safety warning visible while observations drawer is closed', async page => {
    assert.equal((await drawers(page)).side, false)
    await page.evaluate(() => { const L = window.ChemLabDynamicLab, t = L.dispatch({ type: 'add', equipmentType: 'tongs', x: 300, y: 0 }).id; L.dispatch({ type: 'pick', tool: t, reagent: 'na', massG: 0.1 }, { confirmed: true }) })
    await page.waitForFunction(() => document.querySelector('[data-hd="side"]')?.hasAttribute('data-warn'), null, { timeout: 5000 })
    const fab = page.locator('[data-hd="side"]')
    assert.equal(await fab.isVisible(), true)
    assert.equal((await fab.textContent()).trim(), 'Cảnh báo an toàn')
    assert.equal(await page.locator('.dlab-side').isVisible(), false)
  })
}
finally { await browser.close(); await server.close() }

const failed = results.filter(r => !r.pass).length
console.log(`\nLayout panels (${browserName}): ${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
