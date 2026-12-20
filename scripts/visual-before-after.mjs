// Before/after media of the five focus experiments: same commands at the same simulation times and viewport on two builds.
//   node scripts/visual-before-after.mjs <url> <label> [1366x768] [light|dark] [reduce]
// Writes reports/visual-chemistry/<label>/<scene>.png (bench as framed) and <scene>-close.png (“Nhìn vật chọn” on the vessel).
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const [url, label, size = '1366x768', theme = 'light', motion] = process.argv.slice(2)
if (!url || !label) throw new Error('usage: visual-before-after.mjs <url> <label> [WxH] [light|dark] [reduce]')
const [width, height] = size.split('x').map(Number)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'reports', 'visual-chemistry', process.env.SHOTS_DIR || '', label)
await fs.mkdir(out, { recursive: true })

const add = (type, x, extra = {}) => ({ type: 'add', equipmentType: type, x, y: 0, ...extra })
const fill = (id, reagent, mL) => ({ type: 'addReagentTo', id, reagent, mL })
const drop = (reagent, massG) => [[0.1, { type: 'move', id: '$2', x: 200, y: 110 }], [0.2, { type: 'pick', tool: '$2', reagent, massG }], [0.4, { type: 'release', tool: '$2' }], [0.5, { type: 'move', id: '$2', x: 300, y: 0 }]]
// $n = id returned by the n-th command. acts: [simulation second, command]. stills: { simulation second: name }.
const SCENES = {
  'default': { setup: [], acts: [], stills: { 0.5: 'default' } },
  'cuso4-nh3': { setup: [add('beaker100', 200), fill('$0', 'cuso4', 20)], acts: [[6, fill('$0', 'nh3-2m', 3)], [14, fill('$0', 'nh3-2m', 30)], [15, { type: 'stir', id: '$0' }]], stills: { 5: 'cuso4-nh3-before', 13: 'cuso4-nh3-precipitate', 29: 'cuso4-nh3' } },
  'agcl': { setup: [add('beaker100', 200), fill('$0', 'agno3', 30)], acts: [[1, fill('$0', 'nacl', 6)]], stills: { 7: 'agcl' } },
  'carbonate': { setup: [add('beaker100', 200), fill('$0', 'hcl', 40), add('tongs', 300)], acts: drop('caco3', 1), stills: { 7: 'carbonate' } },
  'fe-cuso4': { setup: [add('beaker100', 200), fill('$0', 'cuso4', 40), add('tongs', 300)], acts: drop('fe', 2).map(([t, cmd]) => [t + 6, cmd]), stills: { 5: 'fe-cuso4-before', 18: 'fe-cuso4-during', 51: 'fe-cuso4', 186: 'fe-cuso4-after' } },
  // The older build has no burette: the same titration is poured from a bottle there.
  'titration': label === 'before'
    ? { setup: [add('flask', 200), fill('$0', 'naoh', 10), fill('$0', 'phenolphthalein', 0.15)], acts: [[1, fill('$0', 'hcl', 9)], [5, fill('$0', 'hcl', 1.2)]], stills: { 12: 'titration' } }
    : { setup: [add('flask', 200), fill('$0', 'naoh', 10), fill('$0', 'phenolphthalein', 0.15), add('burette', 200, { y: 105, reagent: 'hcl' })], acts: [[1, { type: 'dispense', tool: '$3', mL: 9 }], [5, { type: 'dispense', tool: '$3', drops: 24 }]], stills: { 5.6: 'titration-drops', 20: 'titration' } }
}

const browser = await chromium.launch({ channel: process.env.CHEMLAB_CHANNEL || undefined, args: ['--use-angle=d3d11'] })
let failed = 0
for (const [name, scene] of Object.entries(SCENES)) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, reducedMotion: motion === 'reduce' ? 'reduce' : 'no-preference', ...(process.env.VIDEO && { recordVideo: { dir: path.join(out, 'video'), size: { width, height } } }) })
  await context.addInitScript(t => { try { localStorage.setItem('chemlab-dlab-onboarded', '1'); localStorage.setItem('chemlab-v5-user-preferences', JSON.stringify({ theme: t })) } catch {} }, theme)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  try {
    await page.goto(new URL('#lab', url).href)
    await page.waitForFunction(() => window.ChemLabDynamicLab?.ready, null, { timeout: 45000 })
    const ids = []
    const run = async cmd => {
      const filled = Object.fromEntries(Object.entries(cmd).map(([k, v]) => [k, typeof v === 'string' && v.startsWith('$') ? ids[Number(v.slice(1))] : v]))
      const r = await page.evaluate(c => window.ChemLabDynamicLab.dispatch(c, { confirmed: true }), filled)
      if (r.outcome !== 'APPLIED') throw new Error(`${filled.type}: ${r.outcome}`)
      return r.id
    }
    // Run the model up to a simulation time and freeze it there, so both builds are compared at the same state.
    const runTo = async t => {
      await page.evaluate(() => { window.ChemLabDynamicLab.state.speed = 4 })
      await page.waitForFunction(at => { const s = window.ChemLabDynamicLab.state; if (s.t < at - 0.07) return false; s.speed = s.t < at ? 0.25 : 0; return s.t >= at }, t, { timeout: 90000 })
    }
    await page.evaluate(() => { window.ChemLabDynamicLab.state.speed = 0 })
    if (name !== 'default') for (const id of await page.evaluate(() => window.ChemLabDynamicLab.state.objects.map(o => o.id))) await run({ type: 'remove', id })
    for (const cmd of scene.setup) ids.push(await run(cmd))
    await page.getByRole('button', { name: 'Xem 3D', exact: true }).click()
    await page.locator('.dlab-3d canvas').first().waitFor({ timeout: 30000 })
    await page.waitForTimeout(1500)
    for (const b of await page.locator('[data-close]:visible').all()) await b.click().catch(() => {}) // drawers shut: the whole bench in view
    await page.locator('[data-tb="fit"]').click({ timeout: 3000 }).catch(() => {})
    await page.waitForTimeout(700)
    const events = [...scene.acts.map(([t, cmd]) => ({ t, cmd })), ...Object.entries(scene.stills).map(([t, shot]) => ({ t: Number(t), shot }))].sort((a, b) => a.t - b.t)
    for (const e of events) {
      await runTo(e.t)
      if (e.cmd) { await run(e.cmd); continue }
      await page.waitForTimeout(500)
      await page.screenshot({ path: path.join(out, `${e.shot}.png`) })
      if (!ids.length) continue
      await page.evaluate(id => window.ChemLabDynamicLab.select(id), ids[0])
      await page.locator('[data-tb="focus3d"]').click()
      for (const b of await page.locator('[data-close]:visible').all()) await b.click().catch(() => {})
      await page.waitForTimeout(900)
      await page.screenshot({ path: path.join(out, `${e.shot}-close.png`) })
      await page.evaluate(() => window.ChemLabDynamicLab.select(null))
      await page.locator('[data-tb="fit"]').click()
      await page.waitForTimeout(700)
    }
    if (errors.length) throw new Error(errors[0])
    console.log('OK  ', name)
  }
  catch (err) { failed += 1; console.log('FAIL', name, err.message.split('\n')[0]) }
  await context.close()
  if (process.env.VIDEO) await page.video()?.saveAs(path.join(out, 'video', `${name}.webm`)).then(() => page.video().delete()).catch(() => {})
}
await browser.close()
process.exit(failed ? 1 : 0)
