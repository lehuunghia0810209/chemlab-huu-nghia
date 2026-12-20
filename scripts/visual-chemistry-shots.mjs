// Visual chemistry screenshots & state assertions for 5 library experiments (2D & 3D).
// Usage: node scripts/visual-chemistry-shots.mjs [chromium|firefox|webkit]
import path from 'node:path'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { chromium, firefox, webkit } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'test-results', 'visual-chemistry')
const browserName = (process.argv[2] || 'chromium').toLowerCase()
const launcher = { chromium, firefox, webkit }[browserName]
if (!launcher) {
  console.error(`Unsupported browser "${browserName}" (use chromium | firefox | webkit)`)
  process.exit(1)
}
await fs.mkdir(outDir, { recursive: true })

const TOOLS = new Set(['bottle', 'tongs', 'spatula', 'electrodes', 'power', 'bridge', 'voltmeter', 'burette'])
const st = (page, fn, arg) => page.evaluate(([f, a]) => new Function('L', 'a', `return (${f})(L, a)`)(window.ChemLabDynamicLab, a), [fn.toString(), arg])
const wait = (page, fn, arg, timeout = 30000, polling = 80) =>
  page.waitForFunction(([f, a]) => new Function('L', 'a', `return (${f})(L, a)`)(window.ChemLabDynamicLab, a), [fn.toString(), arg], { timeout, polling })
const btn = (page, name) => page.getByRole('button', { name, exact: true })
const desc = (page, id) => st(page, (L, id) => L.describe(id), id)
const visOf = (page, id) => st(page, (L, id) => {
  const o = L.state.objects.find(x => x.id === id)
  return { parts: o.vis.parts.map(p => ({ key: p.key, u: p.u, v: p.v, settled: p.settled })), ghosts: (o.vis.ghosts || []).length, bubbles: o.vis.bubbles.map(b => ({ gas: b.gas, u: b.u, v: b.v })) }
}, id)

async function select(page, id) {
  await page.evaluate(id => {
    if (document.activeElement?.matches?.('input, select')) document.activeElement.blur()
    window.ChemLabDynamicLab.select(id)
  }, id)
}
async function sideTab(page, name) {
  if (!(await page.locator('.dlab-sidetabs').isVisible())) await page.locator('.dlab-fab--side').click()
  await page.getByRole('tab', { name, exact: true }).click()
}
async function confirm(page) {
  const b = page.getByRole('button', { name: 'Tôi hiểu, tiếp tục' })
  if (await b.isVisible({ timeout: 500 }).catch(() => false)) await b.click()
}
async function setPaused(page, want) {
  if ((await st(page, L => L.state.paused)) !== want) {
    await page.locator('[data-tb="play"]').click()
    await wait(page, (L, w) => L.state.paused === w, want, 5000, 30)
  }
}
async function setSpeed(page, s) {
  await page.locator('.dlab-speed > summary').first().click()
  await page.locator(`[data-speed="${s}"]`).first().click()
}
async function advanceModel(page, dt, timeout = 30000) {
  const t0 = await st(page, L => L.state.t)
  await wait(page, (L, target) => L.state.t >= target, t0 + dt, timeout, 30)
}
async function ensureHighQuality(page) {
  const toggle = async () => { await page.locator('.dlab-menu summary').click(); await page.locator('[data-hd="quality"]').click() }
  await toggle()
  if ((await page.locator('[data-hd="quality"]').textContent()).includes('Tiết kiệm')) await toggle()
}
async function setTheme(page, theme) {
  await page.evaluate(t => {
    window.ChemLabPreferences?.set?.('theme', t)
    document.documentElement.dataset.theme = t
  }, theme)
}
async function setMode(page, mode) {
  const is3d = await st(page, L => L.is3d())
  if (mode === '3d' && !is3d) {
    await btn(page, 'Xem 3D').click()
    await page.locator('.dlab-3d canvas').waitFor({ timeout: 20000 })
    await wait(page, L => L.is3d(), null, 15000)
    await page.waitForTimeout(900)
  }
  else if (mode === '2d' && is3d) {
    await btn(page, 'Xem 2D').click()
    await wait(page, L => !L.is3d(), null, 15000)
    await page.waitForTimeout(200)
  }
}
async function raf2(page) {
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
}

async function layOutFromLibrary(page, expId) {
  await btn(page, 'Tự do').click()
  await sideTab(page, 'Thư viện')
  if ((await st(page, L => L.state.objects.length)) > 0) {
    await page.locator('[data-exp-clear]').click()
    await page.getByRole('button', { name: 'Tôi hiểu, tiếp tục' }).click()
    await wait(page, L => L.state.objects.length === 0, null, 10000)
  }
  const card = page.locator(`[data-exp-card="${expId}"]`)
  await card.scrollIntoViewIfNeeded()
  await card.getByRole('button', { name: 'Bày dụng cụ' }).click()
  await wait(page, L => L.state.objects.length > 0, null, 10000)
  if (await page.locator('[data-close="lib"]').isVisible()) await page.locator('[data-close="lib"]').click()
  await sideTab(page, 'Quan sát')
  await setMode(page, '3d')
  await page.locator('[data-tb="fit"]').click()
  await page.waitForTimeout(650)
  const laid = await st(page, L => L.state.objects.map(o => ({ id: o.id, type: o.type, reagent: o.reagent || null })))
  return {
    vessels: laid.filter(o => !TOOLS.has(o.type)).map(o => o.id),
    bottle: Object.fromEntries(laid.filter(o => o.type === 'bottle').map(o => [o.reagent, o.id])),
    tools: Object.fromEntries(laid.filter(o => TOOLS.has(o.type) && o.type !== 'bottle').map(o => [o.type, o.id]))
  }
}

async function pourUI(page, bottleId, toId, mL) {
  await select(page, bottleId)
  await page.locator('[data-qa-in="to"]').selectOption(toId)
  await page.locator('[data-qa-in="ml"]').fill(String(mL))
  await page.locator('.dlab-actionbar [data-qa="pour"]').click()
}
async function dropsUI(page, bottleId, toId) {
  await select(page, bottleId)
  await page.locator('[data-qa-in="to"]').selectOption(toId)
  await page.locator('.dlab-actionbar [data-qa="drops"]').click()
}
async function titrateUI(page, buretteId, toId, { drops, mL }) {
  await select(page, buretteId)
  await page.locator('[data-qa-in="to"]').selectOption(toId)
  if (drops) await page.locator(`.dlab-actionbar [data-qa="drop${drops}"]`).click()
  else {
    await page.locator('[data-qa-in="dml"]').fill(String(mL))
    await page.locator('.dlab-actionbar [data-qa="dropml"]').click()
  }
}
async function dropSolidUI(page, toolId, reagent, massG, toId) {
  await select(page, toolId)
  await page.locator('[data-qa-in="solid"]').selectOption(reagent)
  await page.locator('[data-qa-in="mass"]').fill(String(massG))
  await page.locator('.dlab-actionbar [data-qa="pick"]').click()
  await confirm(page)
  await page.locator('[data-qa-in="to"]').selectOption(toId)
  await page.locator('.dlab-actionbar [data-qa="drop-solid"]').click()
  await confirm(page)
}
async function assertResetClean(page) {
  await page.locator('[data-tb="reset"]').click()
  await page.getByRole('button', { name: 'Tôi hiểu, tiếp tục' }).click()
  await wait(page, L => L.state.objects.every(o => !(o.vis?.parts?.length) && !(o.vis?.ghosts?.length)), null, 10000)
  const after = await st(page, L => ({
    parts: L.state.objects.reduce((s, o) => s + (o.vis?.parts?.length || 0), 0),
    ghosts: L.state.objects.reduce((s, o) => s + (o.vis?.ghosts?.length || 0), 0),
    bubbles: L.state.objects.reduce((s, o) => s + (o.vis?.bubbles?.length || 0), 0),
    drops: L.state.drops.length,
    ppts: L.state.objects.reduce((s, o) => s + Object.values(o.contents?.precipitates || {}).reduce((a, b) => a + b, 0), 0)
  }))
  assert.deepEqual(after, { parts: 0, ghosts: 0, bubbles: 0, drops: 0, ppts: 0 }, 'reset leaves no grains, ghosts, bubbles, drops, or precipitates')
}
async function assertPauseFreezes(page, label, fn, arg) {
  assert.equal(await st(page, L => L.state.paused), true, `${label}: simulation paused`)
  const before = await st(page, fn, arg)
  await page.waitForTimeout(500)
  const after = await st(page, fn, arg)
  assert.deepEqual(after, before, `${label}: state frozen while paused`)
}

const server = await preview({ root, preview: { port: 4317 + Math.floor(Math.random() * 400), strictPort: false }, logLevel: 'silent' })
const base = server.resolvedUrls.local[0]
const browser = await launcher.launch({ headless: true })
const results = []
const shots = []

async function capture(page, expId, moment, variants) {
  await setPaused(page, true)
  await select(page, null)
  let curW = 1366, curH = 768, curTheme = 'light'
  for (const [mode, w, h, theme] of variants) {
    const vpChanged = w !== curW || h !== curH
    const modeChanged = (await st(page, L => L.is3d())) !== (mode === '3d')
    if (vpChanged) { await page.setViewportSize({ width: w, height: h }); curW = w; curH = h; await page.waitForTimeout(150) }
    if (theme !== curTheme) { await setTheme(page, theme); curTheme = theme; await page.waitForTimeout(150) }
    if (modeChanged) await setMode(page, mode)
    if (vpChanged || modeChanged) {
      await page.locator('[data-tb="fit"]').click()
      await page.waitForTimeout(mode === '3d' ? 650 : 200)
    }
    await raf2(page)
    const file = `${browserName}-${expId}-${moment}-${mode}-${w}x${h}-${theme}.png`
    await page.screenshot({ path: path.join(outDir, file) })
    shots.push(file)
  }
  if (curTheme !== 'light') await setTheme(page, 'light')
  if (curW !== 1366 || curH !== 768) {
    await page.setViewportSize({ width: 1366, height: 768 })
    await page.waitForTimeout(150)
    await page.locator('[data-tb="fit"]').click()
    await page.waitForTimeout((await st(page, L => L.is3d())) ? 650 : 200)
  }
}

async function runScene(expId, fn) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  await context.addInitScript(() => {
    try {
      localStorage.setItem('chemlab-dlab-onboarded', '1')
      localStorage.setItem('chemlab-v5-user-preferences', JSON.stringify({ theme: 'light' }))
    } catch {}
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error' && !/api\/chat|404/.test(m.text())) errors.push(m.text()) })
  try {
    await page.goto(`${base}#dlab`)
    await page.waitForFunction(() => window.ChemLabDynamicLab?.ready, null, { timeout: 30000 })
    await page.evaluate(() => indexedDB.deleteDatabase('chemlab-dynamic-lab'))
    await ensureHighQuality(page)
    await fn(page)
    if (errors.length) throw new Error(`console errors: ${errors.join(' | ')}`)
    results.push({ expId, pass: true })
  }
  catch (e) {
    results.push({ expId, pass: false, error: String(e.message || e).slice(0, 600) })
    await page.screenshot({ path: path.join(outDir, `${browserName}-${expId}-fail.png`) }).catch(() => {})
  }
  finally { await context.close() }
}

try {
  // 1. exp-copper-ammine: precipitate appears -> settles -> redissolves (ghosts) -> reset clean
  await runScene('exp-copper-ammine', async page => {
    const { vessels: [v0], bottle } = await layOutFromLibrary(page, 'exp-copper-ammine')
    const pre = await visOf(page, v0)
    const dPre = await desc(page, v0)
    assert.equal(pre.parts.length, 0, 'forbidden: no precipitate grains before NH3')
    assert.equal(pre.ghosts, 0, 'forbidden: no ghosts before NH3')
    assert.ok(!(dPre.precipitates['Cu(OH)2'] > 0), 'forbidden: no Cu(OH)2 before NH3')

    await pourUI(page, bottle['nh3-2m'], v0, 2)
    await advanceModel(page, 0.5)
    await setPaused(page, true)
    const d1 = await desc(page, v0)
    const v1 = await visOf(page, v0)
    assert.ok(d1.precipitates['Cu(OH)2'] > 3e-4 && v1.parts.some(p => p.key === 'Cu(OH)2' && !p.settled), 'allowed: Cu(OH)2 precipitate appears suspended')
    assert.equal(v1.bubbles.length, 0, 'forbidden: no gas bubbles in Cu(OH)2 precipitation')
    await capture(page, 'exp-copper-ammine', 'ppt-appear', [['3d', 1366, 768, 'light']])

    await setSpeed(page, 4)
    await setPaused(page, false)
    await wait(page, (L, id) => {
      const p = L.state.objects.find(x => x.id === id).vis.parts
      return p.length > 0 && p.filter(x => x.settled).length / p.length > 0.8
    }, v0, 60000)
    await setPaused(page, true)
    const v2 = await visOf(page, v0)
    assert.ok(v2.parts.filter(p => p.settled).length / v2.parts.length > 0.8, 'allowed: Cu(OH)2 settled')
    assert.equal(v2.bubbles.length, 0, 'forbidden: no bubbles after settling')
    await capture(page, 'exp-copper-ammine', 'ppt-settled', [
      ['3d', 1366, 768, 'light'],
      ['3d', 1920, 1080, 'light']
    ])

    await setSpeed(page, 0.25)
    await setPaused(page, false)
    await pourUI(page, bottle['nh3-2m'], v0, 28)
    await advanceModel(page, 0.25)
    await setPaused(page, true)
    const d3 = await desc(page, v0)
    const v3 = await visOf(page, v0)
    assert.ok((d3.complexes['Cu2+'] || 0) > 1e-3 && v3.ghosts > 0, 'allowed: Cu(OH)2 redissolving into [Cu(NH3)4]2+ with fading ghosts')
    assert.ok(!(d3.precipitates['Cu(OH)2'] > 1e-9) && v3.parts.length === 0, 'forbidden: no solid Cu(OH)2 grains left after excess NH3')
    await capture(page, 'exp-copper-ammine', 'redissolving', [
      ['3d', 1366, 768, 'light'],
      ['3d', 1366, 768, 'dark'],
      ['2d', 1366, 768, 'light']
    ])

    await assertResetClean(page)
  })

  // 2. exp-phenolphthalein-endpoint: burette drop falling (pause freezes drops) -> indicator changes
  await runScene('exp-phenolphthalein-endpoint', async page => {
    const { vessels: [v0], bottle, tools } = await layOutFromLibrary(page, 'exp-phenolphthalein-endpoint')
    const dPre = await desc(page, v0)
    assert.ok(dPre.pH > 12 && !(dPre.indicators.phenolphthalein > 0), 'forbidden: no indicator before adding phenolphthalein')
    assert.equal(await st(page, L => L.state.drops.length), 0, 'forbidden: no falling drops before opening burette')

    await dropsUI(page, bottle.phenolphthalein, v0)
    await wait(page, (L, id) => (L.describe(id).indicators.phenolphthalein || 0) > 0, v0, 10000)
    await advanceModel(page, 0.3)

    await setSpeed(page, 0.25)
    await titrateUI(page, tools.burette, v0, { drops: 10 })
    await wait(page, L => L.state.drops.some(d => d.vy < -500 && d.y > 20), null, 10000, 25)
    await setPaused(page, true)
    assert.ok((await st(page, L => L.state.drops.length)) > 0, 'allowed: burette drops falling mid-air')
    assert.ok((await desc(page, v0)).pH > 12 && (await visOf(page, v0)).parts.length === 0, 'forbidden: endpoint not reached yet and no precipitate')
    await assertPauseFreezes(page, 'burette drops', L => ({ t: L.state.t, drops: L.state.drops.map(d => [d.x, d.y, d.vy]) }))
    await capture(page, 'exp-phenolphthalein-endpoint', 'burette-drop', [
      ['3d', 1366, 768, 'light'],
      ['3d', 1366, 768, 'dark'],
      ['2d', 1366, 768, 'light']
    ])

    await setMode(page, '3d')
    await setSpeed(page, 1)
    await setPaused(page, false)
    await wait(page, L => L.state.drops.length === 0, null, 15000)
    await titrateUI(page, tools.burette, v0, { mL: 4.5 })
    await wait(page, L => L.state.drops.length === 0, null, 15000)
    assert.ok((await desc(page, v0)).pH > 11, 'allowed: still alkaline (pink) after 5 mL HCl')

    await titrateUI(page, tools.burette, v0, { mL: 6 })
    await wait(page, (L, id) => L.state.drops.length === 0 && L.describe(id).pH < 8.2, v0, 15000)
    await advanceModel(page, 0.5)
    await setPaused(page, true)
    const dEnd = await desc(page, v0)
    const vEnd = await visOf(page, v0)
    assert.ok(dEnd.pH >= 1.5 && dEnd.pH <= 1.8 && dEnd.indicators.phenolphthalein > 0, 'allowed: phenolphthalein endpoint crossed (colourless)')
    assert.ok((await st(page, L => L.state.drops.length)) === 0 && vEnd.bubbles.length === 0 && vEnd.parts.length === 0, 'forbidden: no drops, bubbles, or precipitate after endpoint')
    await capture(page, 'exp-phenolphthalein-endpoint', 'indicator-changed', [
      ['3d', 1366, 768, 'light'],
      ['3d', 1920, 1080, 'light']
    ])
  })

  // 3. exp-rate-concentration: CaCO3 + HCl (no bubbles without carbonate -> CO2 gas release)
  await runScene('exp-rate-concentration', async page => {
    const { vessels: [v0, v1], tools } = await layOutFromLibrary(page, 'exp-rate-concentration')
    assert.equal((await visOf(page, v0)).bubbles.length + (await visOf(page, v1)).bubbles.length, 0, 'forbidden: no bubbles when no carbonate')
    assert.ok(!((await desc(page, v0)).gasReleased.CO2 > 0) && !((await desc(page, v1)).gasReleased.CO2 > 0), 'forbidden: no CO2 released before carbonate')

    await dropSolidUI(page, tools.tongs, 'caco3', 1, v0)
    await wait(page, (L, id) => L.state.objects.find(o => o.id === id).vis.bubbles.length >= 3 && (L.describe(id).gasReleased.CO2 || 0) > 0, v0, 20000)
    assert.equal((await visOf(page, v1)).bubbles.length, 0, 'forbidden: beaker B without carbonate still has no bubbles')
    assert.ok(!((await desc(page, v1)).gasReleased.CO2 > 0), 'forbidden: beaker B without carbonate has no CO2')

    await dropSolidUI(page, tools.tongs, 'caco3', 1, v1)
    await wait(page, (L, [a, b]) =>
      L.state.objects.find(o => o.id === a).vis.bubbles.length >= 3 &&
      L.state.objects.find(o => o.id === b).vis.bubbles.length >= 3 &&
      (L.describe(a).gasReleased.CO2 || 0) > (L.describe(b).gasReleased.CO2 || 0) &&
      (L.describe(b).gasReleased.CO2 || 0) > 0,
    [v0, v1], 25000)
    await setPaused(page, true)
    const dA = await desc(page, v0), dB = await desc(page, v1)
    assert.ok(dA.gasReleased.CO2 > dB.gasReleased.CO2 && dB.gasReleased.CO2 > 0, 'allowed: both release CO2, 0.5 M faster than 0.25 M')
    assert.equal((await visOf(page, v0)).parts.length + (await visOf(page, v1)).parts.length, 0, 'forbidden: no precipitate grains in CaCO3 + HCl')
    await assertPauseFreezes(page, 'gas bubbles', (L, id) => ({ t: L.state.t, bubbles: L.state.objects.find(x => x.id === id).vis.bubbles.map(b => [b.u, b.v, b.r]) }), v0)
    await capture(page, 'exp-rate-concentration', 'gas-release', [
      ['3d', 1366, 768, 'light'],
      ['3d', 1366, 768, 'dark'],
      ['2d', 1366, 768, 'light'],
      ['2d', 1920, 1080, 'dark']
    ])
  })

  // 4. exp-chloride-test: no grains before NaCl -> AgCl appears (pause freezes particles) -> settles -> reset clean
  await runScene('exp-chloride-test', async page => {
    const { vessels: [v0], bottle } = await layOutFromLibrary(page, 'exp-chloride-test')
    assert.equal((await visOf(page, v0)).parts.length, 0, 'forbidden: no precipitate grains before AgNO3 meets chloride')
    assert.ok(!((await desc(page, v0)).precipitates.AgCl > 0), 'forbidden: no AgCl precipitate before NaCl')

    await pourUI(page, bottle.nacl, v0, 2)
    await advanceModel(page, 0.5)
    await setPaused(page, true)
    const d1 = await desc(page, v0), v1 = await visOf(page, v0)
    assert.ok(d1.precipitates.AgCl > 9e-4 && v1.parts.some(p => p.key === 'AgCl' && !p.settled), 'allowed: AgCl precipitate grains appear')
    assert.ok(v1.bubbles.length === 0 && v1.ghosts === 0, 'forbidden: no bubbles or ghosts during AgCl precipitation')
    await assertPauseFreezes(page, 'precipitate particles', (L, id) => ({ t: L.state.t, parts: L.state.objects.find(x => x.id === id).vis.parts.map(p => [p.u, p.v, p.settled]) }), v0)
    await capture(page, 'exp-chloride-test', 'ppt-appear', [
      ['3d', 1366, 768, 'light'],
      ['2d', 1366, 768, 'light'],
      ['2d', 1366, 768, 'dark']
    ])

    await setMode(page, '3d')
    await setSpeed(page, 4)
    await setPaused(page, false)
    await wait(page, (L, id) => {
      const p = L.state.objects.find(x => x.id === id).vis.parts
      return p.length > 0 && p.filter(x => x.settled).length / p.length > 0.8
    }, v0, 60000)
    await setPaused(page, true)
    const v2 = await visOf(page, v0)
    assert.ok(v2.parts.filter(p => p.settled).length / v2.parts.length > 0.8, 'allowed: AgCl settled')
    assert.equal(v2.bubbles.length, 0, 'forbidden: no bubbles in AgCl settled state')
    await capture(page, 'exp-chloride-test', 'ppt-settled', [['3d', 1366, 768, 'light']])

    await assertResetClean(page)
  })

  // 5. exp-iron-copper-sulfate: Fe nail in CuSO4 -> copper coating
  await runScene('exp-iron-copper-sulfate', async page => {
    const { vessels: [v0], tools } = await layOutFromLibrary(page, 'exp-iron-copper-sulfate')
    const dPre = await desc(page, v0)
    assert.ok(dPre.solids.length === 0 && !(dPre.dissolved['Fe2+'] > 0), 'forbidden: no iron nail or Fe2+ before step 1')

    await setSpeed(page, 4)
    await dropSolidUI(page, tools.tongs, 'fe', 2, v0)
    await wait(page, (L, id) => L.describe(id).solids.some(s => s.reagent === 'fe' && (s.coat.Cu || 0) > 6e-4), v0, 60000)
    await setPaused(page, true)
    const d1 = await desc(page, v0), v1 = await visOf(page, v0)
    assert.ok(d1.solids.some(s => s.reagent === 'fe' && (s.coat.Cu || 0) > 6e-4) && (d1.dissolved['Fe2+'] || 0) > 6e-4, 'allowed: copper coating nail and Fe2+ formed')
    assert.ok(v1.bubbles.length === 0 && !Object.keys(d1.gasReleased).length && v1.parts.length === 0, 'forbidden: no gas bubbles or precipitate in neutral Fe + CuSO4')
    await capture(page, 'exp-iron-copper-sulfate', 'copper-coating', [
      ['3d', 1366, 768, 'light'],
      ['3d', 1920, 1080, 'dark'],
      ['2d', 1366, 768, 'light'],
      ['2d', 1366, 768, 'dark']
    ])
  })
}
finally {
  await browser.close()
  await server.close()
}

await fs.writeFile(path.join(outDir, `summary-${browserName}.json`), JSON.stringify({ browser: browserName, results, shots }, null, 2))
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.expId}${r.pass ? '' : `\n      ${r.error}`}`)
const failed = results.filter(r => !r.pass).length
console.log(`\nVisual chemistry (${browserName}): ${results.length - failed}/${results.length} passed, ${shots.length} PNGs -> ${outDir}`)
process.exit(failed ? 1 : 0)
