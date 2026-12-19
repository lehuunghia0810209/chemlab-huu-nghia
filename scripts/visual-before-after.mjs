// Before/after media of the five focus experiments, same commands and viewport on two builds.
//   node scripts/visual-before-after.mjs <url> <label>      e.g. https://chemlab-edulab.pages.dev/ before
// Writes reports/visual-chemistry/<label>/<scene>.png and <scene>.webm (3D, 1366×768, light).
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const [url, label] = process.argv.slice(2)
if (!url || !label) throw new Error('usage: visual-before-after.mjs <url> <label>')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'reports', 'visual-chemistry', label)
await fs.mkdir(out, { recursive: true })

const add = (type, x, extra = {}) => ({ type: 'add', equipmentType: type, x, y: 0, ...extra })
const fill = (id, reagent, mL) => ({ type: 'addReagentTo', id, reagent, mL })
// Each scene: set-up commands ($n = id returned by the n-th command), then timed actions [waitMs, command]; `shot` is when the still is taken.
const SCENES = {
  'cuso4-nh3': { setup: [add('beaker100', 200), fill('$0', 'cuso4', 20)], acts: [[800, fill('$0', 'nh3-2m', 3)], [3500, fill('$0', 'nh3-2m', 30)]], shot: 1, stills: { 0: 'cuso4-nh3-precipitate' } },
  'agcl': { setup: [add('beaker100', 200), fill('$0', 'agno3', 30)], acts: [[800, fill('$0', 'nacl', 6)], [5000, null]], shot: 0 },
  'carbonate': { setup: [add('beaker100', 200), fill('$0', 'hcl', 40), add('tongs', 300)], acts: [[800, { type: 'move', id: '$2', x: 200, y: 110 }], [100, { type: 'pick', tool: '$2', reagent: 'caco3', massG: 1 }], [200, { type: 'release', tool: '$2' }], [100, { type: 'move', id: '$2', x: 300, y: 0 }], [6000, null]], shot: 4 },
  'fe-cuso4': { setup: [add('beaker100', 200), fill('$0', 'cuso4', 40), add('tongs', 300)], acts: [[800, { type: 'move', id: '$2', x: 200, y: 110 }], [100, { type: 'pick', tool: '$2', reagent: 'fe', massG: 2 }], [200, { type: 'release', tool: '$2' }], [100, { type: 'move', id: '$2', x: 300, y: 0 }], [500, { fast: true }], [12000, null]], shot: 5 },
  // The older build has no burette: the same titration is poured from a bottle there.
  'titration': label === 'before'
    ? { setup: [add('flask', 200), fill('$0', 'naoh', 10), fill('$0', 'phenolphthalein', 0.15)], acts: [[800, fill('$0', 'hcl', 9)], [2500, fill('$0', 'hcl', 1.2)], [3000, null]], shot: 0 }
    : { setup: [add('flask', 200), fill('$0', 'naoh', 10), fill('$0', 'phenolphthalein', 0.15), add('burette', 200, { y: 105, reagent: 'hcl' })], acts: [[800, { type: 'dispense', tool: '$3', mL: 9 }], [2500, { type: 'dispense', tool: '$3', drops: 24 }], [4500, null]], shot: 1 }
}

const browser = await chromium.launch({ channel: process.env.CHEMLAB_CHANNEL || undefined, args: ['--use-angle=d3d11'] })
let failed = 0
for (const [name, scene] of Object.entries(SCENES)) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, recordVideo: { dir: out, size: { width: 1366, height: 768 } } })
  await context.addInitScript(() => { try { localStorage.setItem('chemlab-dlab-onboarded', '1') } catch {} }) // no tour over the bench
  const page = await context.newPage()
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
    // Only this scene on the bench.
    for (const id of await page.evaluate(() => window.ChemLabDynamicLab.state.objects.map(o => o.id))) await run({ type: 'remove', id })
    for (const cmd of scene.setup) ids.push(await run(cmd))
    await page.getByRole('button', { name: 'Xem 3D', exact: true }).click()
    await page.locator('.dlab-3d canvas').first().waitFor({ timeout: 30000 })
    await page.waitForTimeout(1500)
    for (const b of await page.locator('[data-close]:visible').all()) await b.click().catch(() => {}) // drawers shut: the whole bench in view
    await page.locator('[data-tb="fit"]').click({ timeout: 3000 }).catch(() => {})
    await page.waitForTimeout(600)
    for (const [i, [wait, cmd]] of scene.acts.entries()) {
      await page.waitForTimeout(wait)
      if (cmd?.fast) await page.locator('[data-speed="4"]').first().click()
      else if (cmd) await run(cmd)
      if (scene.stills?.[i]) {
        await page.waitForTimeout(1600)
        await page.locator('.dlab-3d canvas').first().screenshot({ path: path.join(out, `${scene.stills[i]}.png`) })
      }
      if (i === scene.shot) {
        await page.waitForTimeout(cmd ? 450 : 0)
        await page.locator('.dlab-3d canvas').first().screenshot({ path: path.join(out, `${name}.png`) })
      }
    }
    await page.waitForTimeout(1500)
    console.log('OK  ', name)
  }
  catch (err) { failed += 1; console.log('FAIL', name, err.message.split('\n')[0]) }
  const video = page.video()
  await context.close()
  await video.saveAs(path.join(out, `${name}.webm`))
  await video.delete()
}
await browser.close()
process.exit(failed ? 1 : 0)
