// 3D camera focus & drag stability tests across viewports, themes and reduced motion.
//   node scripts/camera-focus.mjs <baseUrl> [chromium|firefox|webkit]
import assert from 'node:assert/strict'
import { chromium, firefox, webkit } from 'playwright-core'

const [baseUrl, engine = 'chromium'] = process.argv.slice(2)
const engines = { chromium, firefox, webkit }
if (!baseUrl || !engines[engine]) {
  console.error('usage: node scripts/camera-focus.mjs <baseUrl> [chromium|firefox|webkit]')
  process.exit(1)
}

const BEAKER_H = 70 // mm (EQUIPMENT.beaker100.h)
const CASES = [
  { name: '1366x768 light tongs', width: 1366, height: 768, theme: 'light', reducedMotion: 'no-preference', tool: 'tongs' },
  { name: '1366x768 dark bottle', width: 1366, height: 768, theme: 'dark', reducedMotion: 'no-preference', tool: 'bottle' },
  { name: '1920x1080 light bottle', width: 1920, height: 1080, theme: 'light', reducedMotion: 'no-preference', tool: 'bottle' },
  { name: '1920x1080 dark tongs', width: 1920, height: 1080, theme: 'dark', reducedMotion: 'no-preference', tool: 'tongs' },
  { name: '1366x768 dark reduce', width: 1366, height: 768, theme: 'dark', reducedMotion: 'reduce', tool: 'tongs' }
]

const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const camDelta = (a, b) => Math.max(dist3(a.pos, b.pos), dist3(a.target, b.target))
const camDist = c => dist3(c.pos, c.target)
const getCam = page => page.evaluate(() => window.ChemLabDynamicLab.camera3d())

async function settle(page, reduced) {
  await page.waitForTimeout(reduced ? 120 : 650)
  await page.evaluate(() => { window.__camK = '' })
  await page.waitForFunction(() => {
    const c = window.ChemLabDynamicLab.camera3d()
    const k = c ? [...c.pos, ...c.target].map(n => n.toFixed(4)).join(',') : ''
    const ok = Boolean(k) && window.__camK === k
    window.__camK = k
    return ok
  }, null, { polling: 100, timeout: 6000 })
}

async function runCase(browser, cfg) {
  const reduced = cfg.reducedMotion === 'reduce'
  const context = await browser.newContext({ viewport: { width: cfg.width, height: cfg.height }, colorScheme: cfg.theme, reducedMotion: cfg.reducedMotion })
  await context.addInitScript(t => {
    try { localStorage.setItem('chemlab-dlab-onboarded', '1'); localStorage.setItem('chemlab-v5-user-preferences', JSON.stringify({ theme: t })) } catch {}
  }, cfg.theme)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })

  try {
    await page.goto(new URL('#lab', baseUrl).href)
    await page.waitForFunction(() => window.ChemLabDynamicLab?.ready, null, { timeout: 45000 })
    const dispatch = async cmd => {
      const r = await page.evaluate(c => window.ChemLabDynamicLab.dispatch(c, { confirmed: true }), cmd)
      assert.equal(r.outcome, 'APPLIED', `${cmd.type}: ${r.outcome}`)
      return r.id
    }
    await page.evaluate(() => { window.ChemLabDynamicLab.state.speed = 0 })
    for (const id of await page.evaluate(() => window.ChemLabDynamicLab.state.objects.map(o => o.id))) await dispatch({ type: 'remove', id })
    const beakerId = await dispatch({ type: 'add', equipmentType: 'beaker100', x: 180, y: 0 })
    const toolId = await dispatch(cfg.tool === 'bottle'
      ? { type: 'add', equipmentType: 'bottle', reagent: 'hcl', x: 340, y: 0 }
      : { type: 'add', equipmentType: 'tongs', x: 340, y: 0 })

    await page.getByRole('button', { name: 'Xem 3D', exact: true }).click()
    await page.locator('.dlab-3d canvas').first().waitFor({ timeout: 30000 })
    await page.waitForFunction(() => window.ChemLabDynamicLab.is3d() && Boolean(window.ChemLabDynamicLab.camera3d()), null, { timeout: 15000 })
    await page.locator('[data-tb="fit"]').click()
    await settle(page, reduced)
    const framedCam = await getCam(page)
    const beakerPt = [1.80, BEAKER_H * 0.4 * 0.01, 0]
    const toolPt = [3.40, 0.40, 0]

    // (1) With tool/bottle selected, focus3d moves closer to the beaker (not the tool/bottle).
    await page.evaluate(id => window.ChemLabDynamicLab.select(id), toolId)
    await settle(page, reduced)
    const before1 = await getCam(page)
    await page.locator('[data-tb="focus3d"]').click()
    await settle(page, reduced)
    const focus1 = await getCam(page)
    assert.ok(dist3(focus1.pos, beakerPt) < dist3(before1.pos, beakerPt) - 0.3, 'focus3d did not move closer to beaker')
    assert.ok(dist3(focus1.target, beakerPt) < 0.2, 'focus3d target not on beaker')
    assert.ok(dist3(focus1.target, beakerPt) < dist3(focus1.target, toolPt), 'focus3d targeted tool instead of beaker')
    assert.ok(dist3(focus1.pos, beakerPt) < dist3(focus1.pos, toolPt), 'focus3d camera closer to tool than beaker')

    // (2) Return to framed view, deselect all; focus3d still focuses the only vessel.
    await page.evaluate(() => window.ChemLabDynamicLab.select(null)) // same UI state as framedCam: the action bar changes the insets
    await page.locator('[data-tb="fit"]').click()
    await settle(page, reduced)
    assert.ok(camDelta(await getCam(page), framedCam) < 0.05, 'fit did not return to framed view')
    await page.evaluate(() => window.ChemLabDynamicLab.select(null))
    assert.equal(await page.evaluate(() => window.ChemLabDynamicLab.selected()), null)
    const before2 = await getCam(page)
    await page.locator('[data-tb="focus3d"]').click()
    await settle(page, reduced)
    const focus2 = await getCam(page)
    assert.ok(dist3(focus2.pos, beakerPt) < dist3(before2.pos, beakerPt) - 0.3, 'unselected focus3d did not move closer')
    assert.ok(dist3(focus2.target, beakerPt) < 0.2, 'unselected focus3d target not on beaker')

    // (3) Beaker rim & base are inside canvas, above .dlab-dock and not under an open side panel.
    const box = await page.evaluate(({ id, h }) => {
      const lab = window.ChemLabDynamicLab
      const o = lab.state.objects.find(x => x.id === id)
      const rect = el => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom } }
      const panels = [...document.querySelectorAll('.dlab-drawer')].filter(el => el.offsetParent !== null).map(rect).filter(r => r.r > r.l && r.b > r.t)
      return {
        base: lab.worldToScreen3d(o.x, o.y),
        rim: lab.worldToScreen3d(o.x, o.y + h),
        mid: lab.worldToScreen3d(o.x, o.y + h / 2),
        pos: { x: o.x, y: o.y },
        canvas: rect(document.querySelector('.dlab-3d canvas')),
        dock: rect(document.querySelector('.dlab-dock')),
        panels
      }
    }, { id: beakerId, h: BEAKER_H })
    assert.ok(box.panels.length > 0, 'expected an open side panel')
    assert.ok(box.rim.y < box.base.y, 'beaker rim should project above base')
    for (const [label, p] of [['base', box.base], ['rim', box.rim]]) {
      assert.ok(p.x >= box.canvas.l && p.x <= box.canvas.r && p.y >= box.canvas.t && p.y <= box.canvas.b, `${label} outside canvas`)
      assert.ok(p.y < box.dock.t, `${label} overlaps .dlab-dock`)
      assert.ok(box.panels.every(r => !(p.x >= r.l && p.x <= r.r && p.y >= r.t && p.y <= r.b)), `${label} under open side panel`)
    }

    // (4) Real-mouse drag leaves camera unchanged during/after drag; pressing F while dragging does nothing.
    const camDrag0 = await getCam(page)
    await page.mouse.move(box.mid.x, box.mid.y)
    await page.mouse.down()
    await page.mouse.move(box.mid.x + 80, box.mid.y - 25, { steps: 8 })
    await page.waitForTimeout(100)
    const midPos = await page.evaluate(id => { const o = window.ChemLabDynamicLab.state.objects.find(x => x.id === id); return { x: o.x, y: o.y } }, beakerId)
    assert.ok(Math.hypot(midPos.x - box.pos.x, midPos.y - box.pos.y) > 4, 'real-mouse drag did not move beaker')
    assert.ok(camDelta(await getCam(page), camDrag0) < 1e-4, 'camera changed during drag')
    await page.keyboard.press('f')
    await page.waitForTimeout(300)
    assert.ok(camDelta(await getCam(page), camDrag0) < 1e-4, 'pressing F while dragging moved camera')
    await page.mouse.up()
    await page.waitForTimeout(600)
    assert.ok(camDelta(await getCam(page), camDrag0) < 1e-4, 'camera changed after drag')

    // (5) Vua khung (data-tb=fit) returns to the framed view.
    await page.evaluate(() => window.ChemLabDynamicLab.select(null)) // same UI state as framedCam: the action bar changes the insets
    await page.locator('[data-tb="fit"]').click()
    await settle(page, reduced)
    const fitEnd = await getCam(page)
    assert.ok(camDist(fitEnd) > camDist(focus2) + 0.5, 'fit did not zoom back out')
    assert.ok(dist3(fitEnd.pos, framedCam.pos) < 0.45 && dist3(fitEnd.target, framedCam.target) < 0.25, 'fit did not return to framed view')

    // (6) No pageerror and no console error.
    assert.deepEqual(errors, [], errors.join('; '))
  }
  finally { await context.close() }
}

const launchOpts = engine === 'chromium' ? { channel: process.env.CHEMLAB_CHANNEL || undefined, args: ['--use-angle=d3d11'] } : {}
const browser = await engines[engine].launch(launchOpts)
let passed = 0
let failed = 0
for (const cfg of CASES) {
  try { await runCase(browser, cfg); passed += 1; console.log(`PASS ${cfg.name}`) }
  catch (err) { failed += 1; console.log(`FAIL ${cfg.name} - ${err.message.split('\n')[0]}`) }
}
await browser.close()
console.log(`Summary: ${passed} PASS, ${failed} FAIL`)
process.exit(failed ? 1 : 0)
