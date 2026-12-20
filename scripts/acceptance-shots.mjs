// Acceptance sweep of the lab layout: three screens × light/dark × motion × focus, with repeated panel toggling.
// node scripts/acceptance-shots.mjs <outDir>   (serves dist/; browser from CHEMLAB_BROWSER)
import fs from 'node:fs/promises'
import { chromium, firefox, webkit } from 'playwright-core'
import { preview } from 'vite'

const name = process.env.CHEMLAB_BROWSER || 'chromium'
const out = process.argv[2] || 'test-results/acceptance'
await fs.mkdir(out, { recursive: true })
const server = await preview({ preview: { port: 4790, strictPort: false }, logLevel: 'silent' })
const browser = await { chromium, firefox, webkit }[name].launch(name === 'chromium' ? { channel: 'chrome' } : {})
let failed = 0
for (const [width, height] of [[1366, 768], [1920, 1080], [390, 844]]) for (const colorScheme of ['light', 'dark']) for (const reducedMotion of ['no-preference', 'reduce']) {
  const tag = `${width}-${colorScheme}${reducedMotion === 'reduce' ? '-reduce' : ''}`
  const page = await browser.newPage({ viewport: { width, height }, colorScheme, reducedMotion })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => localStorage.setItem('chemlab-dlab-coach', '1'))
  await page.goto(server.resolvedUrls.local[0] + '#lab', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.ChemLabDynamicLab?.ready)
  await page.evaluate(() => {
    const lab = window.ChemLabDynamicLab
    const send = c => lab.dispatch(c, { confirmed: true })
    const a = lab.state.objects.find(o => o.type === 'beaker100')
    send({ type: 'addReagentTo', id: a.id, reagent: 'cuso4', mL: 25 })
    send({ type: 'addReagentTo', id: a.id, reagent: 'naoh', mL: 15 })
  })
  const measure = () => page.evaluate(() => {
    const stage = document.querySelector('.dlab-stage').getBoundingClientRect()
    const shown = s => { const el = document.querySelector(s); return el && el.getClientRects().length ? el.getBoundingClientRect() : null }
    const lib = shown('.dlab-lib'), side = shown('.dlab-side'), focus = shown('[data-hd="focus"]')
    return { bench: Math.round(stage.width - (innerWidth >= 1100 ? (lib?.width || 0) + (side?.width || 0) : 0)), stageH: Math.round(stage.height),
      focusVisible: !!focus && focus.right <= innerWidth && focus.left >= 0, focusH: Math.round(focus?.height || 0),
      overflowX: document.documentElement.scrollWidth > innerWidth + 1, objects: JSON.stringify(window.ChemLabDynamicLab.state.objects.map(o => [o.id, o.x, o.y])) }
  })
  const before = await measure()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${out}/${name}-${tag}-default.png` })
  await page.locator('[data-hd="focus"]').click()
  await page.waitForTimeout(1200)
  const focused = await measure()
  await page.screenshot({ path: `${out}/${name}-${tag}-focus.png` })
  await page.keyboard.press('Escape')
  for (let i = 0; i < 20; i++) {
    for (const which of ['lib', 'side']) {
      const open = await page.locator(`.dlab-fab--${which}`).isHidden()
      await page.locator(open ? `[data-close="${which}"]` : `.dlab-fab--${which}`).click()
    }
  }
  const after = await measure()
  const problems = [...errors]
  if (!before.focusVisible || before.focusH < 36) problems.push('focus button not visible or too small')
  if (focused.bench < before.bench || focused.stageH < before.stageH) problems.push('focus did not give the bench more room')
  if (before.overflowX || focused.overflowX) problems.push('horizontal scroll')
  if (after.objects !== before.objects) problems.push('objects moved by panel toggling')
  if (problems.length) failed++
  console.log(`${problems.length ? 'FAIL' : 'PASS'} ${tag} bench ${before.bench}x${before.stageH} -> ${focused.bench}x${focused.stageH} ${problems.join('; ')}`)
  await page.close()
}
await browser.close()
await server.close()
console.log(`acceptance ${name}: ${12 - failed}/12`)
process.exit(failed ? 1 : 0)
