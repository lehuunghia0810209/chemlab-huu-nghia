// Regression: object ids start again at o1 when a lab, an experiment or a save is opened. With the 3D view open, the
// node of the old object must not be reused for a new object of another type (the render loop stopped in 7.1.0).
// Usage: node scripts/labware-id-reuse.mjs <distDir>
import path from 'node:path'
import { preview } from 'vite'
import { chromium } from 'playwright-core'
import { GUIDED } from '../src/dlab/guided.js'

const server = await preview({ build: { outDir: path.resolve(process.argv[2] || 'dist') }, preview: { port: 6200 + Math.floor(Math.random() * 500) }, logLevel: 'silent' })
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' })).newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
await page.addInitScript(() => { try { localStorage.setItem('chemlab-dlab-onboarded', '1') } catch {} })
await page.goto(`${server.resolvedUrls.local[0]}#dlab`)
await page.waitForFunction(() => window.ChemLabDynamicLab?.ready)
await page.evaluate(() => window.ChemLabDynamicLab.toggle3d())
let failed = 0
for (const id of GUIDED.map(g => g.id)) {
  errors.length = 0
  const kinds = () => page.evaluate(() => window.ChemLabDynamicLab.state.objects.map(o => `${o.id}:${o.type}`).join(' '))
  const before = await kinds()
  await page.evaluate(id => { window.ChemLabDynamicLab.startGuided(id) }, id)
  await page.waitForTimeout(150)
  const t0 = await page.evaluate(() => { window.ChemLabDynamicLab.state.paused = false; return window.ChemLabDynamicLab.state.t })
  await page.waitForTimeout(350)
  const runs = await page.evaluate(t => window.ChemLabDynamicLab.state.t > t, t0)
  const ok = runs && !errors.length
  if (!ok) failed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'} guided ${id}${ok ? '' : ` — loop ${runs ? 'runs' : 'stopped'}; ${errors[0] || ''}; before ${before} → ${await kinds()}`}`)
}
await browser.close()
await server.close()
console.log(`${GUIDED.length - failed}/${GUIDED.length} passed`)
process.exitCode = failed ? 1 : 0
