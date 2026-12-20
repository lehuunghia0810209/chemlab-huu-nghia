// Regressions found in review: fullscreen keeps simulating, a laid-out experiment shows nothing pouring,
// reset drops a held vessel, and the 3D camera re-frames a new bench.   node scripts/fix-regressions.mjs <url> [browser]
import assert from 'node:assert/strict'
import * as pw from 'playwright-core'

const [url, browserName = 'chromium'] = process.argv.slice(2)
if (!url) throw new Error('usage: fix-regressions.mjs <url> [chromium|firefox|webkit]')
const browser = await pw[browserName].launch(browserName === 'chromium' ? { args: ['--use-angle=d3d11'] } : {})
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors = []
page.on('pageerror', e => errors.push(e.message))
await page.addInitScript(() => { try { localStorage.setItem('chemlab-dlab-onboarded', '1') } catch {} })
await page.goto(new URL('#lab', url).href)
await page.waitForFunction(() => window.ChemLabDynamicLab?.ready, null, { timeout: 45000 })
const lab = (fn, arg) => page.evaluate(`(${fn})(window.ChemLabDynamicLab, ${JSON.stringify(arg ?? null)})`)

await page.getByRole('button', { name: 'Xem 3D', exact: true }).click()
await page.waitForFunction(() => window.ChemLabDynamicLab.camera3d(), null, { timeout: 30000 })
await page.waitForTimeout(800)
const before = await lab(L => L.camera3d())
assert.equal(await lab(L => L.layOut('exp-phenolphthalein-endpoint')), true)
await page.waitForTimeout(900)
assert.equal(await lab(L => L.state.streams.length), 0, 'prepared solutions are not pouring')
assert.notDeepEqual(await lab(L => L.camera3d()), before, '3D re-framed the new bench')
console.log('PASS lay-out: no phantom stream, 3D re-framed')

await page.evaluate(() => document.addEventListener('keydown', () => document.querySelector('.dlab').requestFullscreen(), { once: true }))
await page.keyboard.press('Shift')
await page.waitForFunction(() => document.fullscreenElement)
const t0 = await lab(L => L.state.t)
await page.waitForTimeout(1200)
assert.ok(await lab(L => L.state.t) > t0 + 0.3, 'simulation runs in fullscreen')
console.log('PASS fullscreen keeps simulating')
assert.deepEqual(errors, [])
await browser.close()
