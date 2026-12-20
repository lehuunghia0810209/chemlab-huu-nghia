// Regression cases for the second adversarial review: each was a real defect in the first version of the fixes.
import assert from 'node:assert/strict'
import { createSim } from '../src/dlab/engine/sim.js'
import { describe } from '../src/dlab/engine/domain.js'

let passed = 0, failed = 0
function test(name, fn) {
  try { fn(); passed++; console.log('PASS', name) }
  catch (e) { failed++; console.log('FAIL', name, '::', String(e.message).split('\n').join(' | ')) }
}
function bench() {
  const sim = createSim(1)
  const send = cmd => { const r = sim.dispatch(cmd, { confirmed: true }); assert.equal(r.ok, true, `${cmd.type}: ${r.outcome}`); return r }
  const put = (equipmentType, x, y = 0) => send({ type: 'add', equipmentType, x, y }).id
  const fill = (id, reagent, mL) => send({ type: 'addReagentTo', id, reagent, mL })
  const obj = id => sim.state.objects.find(o => o.id === id)
  const said = re => sim.state.log.some(e => re.test(e.text))
  return { sim, send, put, fill, obj, said, d: id => describe(sim.state, id), run: s => sim.runFor(s) }
}
function cell(reagent, mL) {
  const b = bench()
  const A = b.put('beaker100', 300); b.fill(A, reagent, mL)
  const E = b.put('electrodes', 300, 10), P = b.put('power', 500)
  b.send({ type: 'wire', from: P, to: E }); b.send({ type: 'power', id: P, on: true, volts: 6 })
  return { b, A, E, P }
}
const cl2 = b => b.sim.state.gas.Cl2 || 0

test('a loaded save cannot carry a chlorine confirmation', () => {
  const { b, P } = cell('cucl2', 30)
  const saved = structuredClone(b.sim.state)
  b.sim.load(saved)
  const before = cl2(b)
  b.run(3)
  assert.equal(cl2(b), before)
  assert.equal(b.obj(P).on, false)
})
test('lifting the electrodes ends the confirmation', () => {
  const { b, A, E, P } = cell('cucl2', 30)
  b.run(1)
  b.send({ type: 'move', id: E, x: 700, y: 120 }); b.run(1)
  const before = cl2(b)
  b.send({ type: 'move', id: E, x: b.obj(A).x, y: 10 }); b.run(3)
  assert.equal(cl2(b), before)
  assert.equal(b.obj(P).on, false)
})
for (const [name, first, second] of [['barium chloride with ammonia', ['bacl2', 0.009], ['nh3', 0.009]], ['excess HCl over ammonia', ['hcl', 0.01], ['nh3', 0.005]]]) {
  test(`drying ${name} stays electroneutral and truthful`, () => {
    const b = bench(), A = b.put('beaker100', 300)
    b.fill(A, ...first); b.fill(A, ...second); b.run(1)
    const r = b.d(A).residue || {}
    if (first[0] === 'bacl2') {
      assert.ok((r['Cl-'] || 0) >= 2 * (r['Ba2+'] || 0) * 0.99, 'barium keeps its chloride')
      b.fill(A, 'water', 20); b.run(0.5)
      assert.ok(b.d(A).pH < 9, `no strong base appears from a dried salt: pH ${b.d(A).pH}`)
    }
    else assert.ok(!b.said(/không để lại chất rắn/) || !(r['Cl-'] > 0), 'does not say "no solid" next to a residue')
  })
}
test('KSCN half cell names thiocyanate, not a coating', () => {
  const b = bench(), A = b.put('beaker100', 200), B = b.put('beaker100', 400)
  b.fill(A, 'znso4', 50); b.fill(B, 'cuso4', 50)
  for (const [metal, V] of [['zn', A], ['cu', B]]) {
    const t = b.put('tongs', b.obj(V).x, 140)
    b.send({ type: 'pick', tool: t, reagent: metal, massG: 1 }); b.send({ type: 'release', tool: t })
  }
  const br = b.put('bridge', 300, 40); b.send({ type: 'link', id: br, a: A, b: B })
  const V = b.put('voltmeter', 600)
  for (const s of b.sim.state.objects.filter(o => o.type === 'solid')) b.send({ type: 'wire', from: V, to: s.id })
  b.fill(B, 'kscn', 5); b.run(1)
  assert.match(b.obj(V).status || '', /SCN/)
})
test('carbonated water is not reported as decomposing NaHCO₃', () => {
  const b = bench(), h = b.put('burner', 200), A = b.put('beaker100', 200, 30)
  b.fill(A, 'water', 30)
  const g = b.put('gasTank', 400); b.send({ type: 'co2', id: g, target: A, on: true }); b.run(3)
  b.send({ type: 'burner', id: h, on: true }); b.run(200)
  assert.ok(!b.said(/NaHCO₃ bị nhiệt phân/))
})
console.log(`Chemistry review regressions: ${passed}/${passed + failed} passed`)
process.exit(failed ? 1 : 0)
