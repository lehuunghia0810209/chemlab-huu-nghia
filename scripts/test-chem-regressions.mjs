// Independent regression test suite for ChemLab chemistry safety & correctness fixes.
// Drives createSim(seed) from src/dlab/engine/sim.js strictly via sim.dispatch (FREE mode).
// All expected chemical & physical values are computed independently from CRC / NBS / CODATA constants
// and the task specification, never read back from the engine.
//
// Output: `PASS|FAIL group :: case :: detail`, final count, exit code 1 on any failure.

import assert from 'node:assert/strict'
import { createSim, checkInvariants, benchInventory, snapshot, restore, byId, volumeOf, surfaceY } from '../src/dlab/engine/sim.js'
import { describe } from '../src/dlab/engine/domain.js'

// ── Independent physical & chemical constants (CRC / NBS / CODATA / Bjerrum) ──
const ROOM_T = 25
const KW = 1.0e-14
const FARADAY = 96485 // C/mol (CODATA)
const R_GAS = 8.314462618 // J/(mol·K)
const DH_NEUT = 55840 // J/mol, H+ + OH- -> H2O (NBS)
const RHO_WATER = 0.997 // g/mL at 25 °C
const CP_WATER = 4.18 // J/(g·K)
const CP_GLASS = 0.84 // J/(g·K)
const BEAKER100_GLASS_G = 60 // g

// Electrolysis model constants for CuCl2 (CRC E°(Cl2/Cl-) - E°(Cu2+/Cu) = 1.36 - 0.34 = 1.02 V, overpotential 0.4 V, R = 4 Ω)
const CUCL2_V_DECOMP = 1.02
const CUCL2_V_OVER = 0.4
const CUCL2_R_OHM = 4

// Acid / complexation constants for independent electroneutrality verification
const KA_SO4 = 1.0e-2
const KA_OAC = 1.75e-5
const KA_NH4 = 5.6e-10
const KA1_CO3 = 4.45e-7
const KA2_CO3 = 4.69e-11
const HYD_KA = { 'Zn2+': 10 ** -8.96, 'Cu2+': 10 ** -7.95, 'Fe2+': 10 ** -9.5, 'Fe3+': 10 ** -2.19 }
const DIMER_CU = 10 ** -10.43
const AMMINE = {
  'Ag+': [10 ** 3.24, 10 ** 7.05],
  'Zn2+': [10 ** 2.37, 10 ** 4.81, 10 ** 7.31, 10 ** 9.46],
  'Cu2+': [10 ** 4.31, 10 ** 7.98, 10 ** 11.02, 10 ** 13.32]
}
const SCN_K1 = 10 ** 3.03

// Independent IUPAC atomic & molar masses
const AW = {
  H: 1.008, C: 12.011, N: 14.007, O: 15.999, Na: 22.990, Mg: 24.305,
  S: 32.06, Cl: 35.45, K: 39.098, Ca: 40.078, Mn: 54.938, Fe: 55.845,
  Cu: 63.546, Zn: 65.38, Ag: 107.868, I: 126.904, Ba: 137.327
}
const MM = {
  Na: AW.Na,
  Mg: AW.Mg,
  Zn: AW.Zn,
  Fe: AW.Fe,
  Cu: AW.Cu,
  CaCO3: AW.Ca + AW.C + 3 * AW.O,
  NaCl: AW.Na + AW.Cl,
  KNO3: AW.K + AW.N + 3 * AW.O,
  NaHCO3: AW.Na + AW.H + AW.C + 3 * AW.O
}

// Stock bottle concentrations & compositions for independent mass/element accounting
const STOCK = {
  hcl: { kind: 'solution', M: 0.5, el: { Cl: 1 } },
  h2so4: { kind: 'solution', M: 0.25, el: { S: 1 } },
  hno3: { kind: 'solution', M: 0.5, el: { N: 1 } },
  ch3cooh: { kind: 'solution', M: 1.0, el: { C: 2 } },
  naoh: { kind: 'solution', M: 0.5, el: { Na: 1 } },
  koh: { kind: 'solution', M: 0.5, el: { K: 1 } },
  caoh2: { kind: 'solution', M: 0.02, el: { Ca: 1 } },
  nh3: { kind: 'solution', M: 0.5, el: { N: 1 } },
  'nh3-2m': { kind: 'solution', M: 2.0, el: { N: 1 } },
  nacl: { kind: 'solution', M: 0.5, el: { Na: 1, Cl: 1 } },
  na2so4: { kind: 'solution', M: 0.2, el: { Na: 2, S: 1 } },
  bacl2: { kind: 'solution', M: 0.2, el: { Ba: 1, Cl: 2 } },
  agno3: { kind: 'solution', M: 0.1, el: { Ag: 1, N: 1 } },
  cuso4: { kind: 'solution', M: 0.5, el: { Cu: 1, S: 1 } },
  cucl2: { kind: 'solution', M: 0.5, el: { Cu: 1, Cl: 2 } },
  feso4: { kind: 'solution', M: 0.2, el: { Fe: 1, S: 1 } },
  fecl3: { kind: 'solution', M: 0.2, el: { Fe: 1, Cl: 3 } },
  znso4: { kind: 'solution', M: 0.5, el: { Zn: 1, S: 1 } },
  mgcl2: { kind: 'solution', M: 0.2, el: { Mg: 1, Cl: 2 } },
  cacl2: { kind: 'solution', M: 0.2, el: { Ca: 1, Cl: 2 } },
  na2co3: { kind: 'solution', M: 0.2, el: { Na: 2, C: 1 } },
  nahco3: { kind: 'solution', M: 0.5, el: { Na: 1, C: 1 } },
  ki: { kind: 'solution', M: 0.1, el: { K: 1, I: 1 } },
  kscn: { kind: 'solution', M: 0.1, el: { K: 1, S: 1, C: 1, N: 1 } },
  kmno4: { kind: 'solution', M: 0.02, el: { K: 1, Mn: 1 } },
  iodine: { kind: 'solution', M: 0.01, el: { K: 5, I: 7 } }, // 0.01 M I2 + 0.05 M KI
  water: { kind: 'liquid', el: {} },
  ethanol: { kind: 'liquid', el: {} },
  oil: { kind: 'liquid', el: {} },
  na: { kind: 'solid', tool: 'tongs', mm: MM.Na, el: { Na: 1 } },
  mg: { kind: 'solid', tool: 'tongs', mm: MM.Mg, el: { Mg: 1 } },
  zn: { kind: 'solid', tool: 'tongs', mm: MM.Zn, el: { Zn: 1 } },
  fe: { kind: 'solid', tool: 'tongs', mm: MM.Fe, el: { Fe: 1 } },
  cu: { kind: 'solid', tool: 'tongs', mm: MM.Cu, el: { Cu: 1 } },
  caco3: { kind: 'solid', tool: 'tongs', mm: MM.CaCO3, el: { Ca: 1, C: 1 } },
  'nacl-s': { kind: 'solid', tool: 'spatula', mm: MM.NaCl, el: { Na: 1, Cl: 1 } },
  'kno3-s': { kind: 'solid', tool: 'spatula', mm: MM.KNO3, el: { K: 1, N: 1 } },
  'nahco3-s': { kind: 'solid', tool: 'spatula', mm: MM.NaHCO3, el: { Na: 1, C: 1 } }
}

// Message matchers (Vietnamese & English phrasings for honest out-of-model & safety warnings)
const NOT_MODELLED_RE = /chưa\s+(?:được\s+)?mô\s*hình|chưa\s+(?:có\s+)?mô\s*hình|chưa\s+hỗ\s*trợ|không\s+(?:được\s+)?mô\s*hình|không\s+hỗ\s*trợ|ngoài\s+phạm\s+vi\s+mô\s*hình|không\s+nằm\s+trong\s+mô\s*hình|không\s+tính|không\s+bao\s+gồm|chưa\s+tính|not\s+model|unsupported|out\s+of\s+model/i
const NO_REACTION_RE = /không\s+có\s+phản\s+ứng|không\s+phản\s+ứng/i
const CL2_WARN_RE = /cl₂|cl2|clo|điện\s*phân|độc|xác\s*nhận|cảnh\s*báo|ngắt|tắt|chlorine|toxic|confirm|interlock/i

// ── Independent math & electroneutrality helpers ─────────────────────────
const near = (a, b, tol, msg) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} (±${tol})`)
const rel = (a, b, r, msg) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= Math.abs(b) * r + 1e-12, `${msg}: got ${a}, expected ${b} (±${(r * 100).toFixed(1)}%)`)

const ION_Z = {
  'Na+': 1, 'K+': 1, 'Ag+': 1, 'Ba2+': 2, 'Ca2+': 2, 'Mg2+': 2,
  'Zn2+': 2, 'Cu2+': 2, 'Fe2+': 2, 'Fe3+': 3, 'Mn2+': 2,
  'Cl-': -1, 'NO3-': -1, 'I-': -1, 'SCN-': -1, 'MnO4-': -1, I2: 0
}
function freeMetalIndep(ion, C, h, S = 0) {
  const b = 1 + (HYD_KA[ion] ? HYD_KA[ion] / h : 0) + S
  if (ion !== 'Cu2+') return C / b
  const a = 2 * DIMER_CU / (h * h)
  return 2 * C / (b + Math.sqrt(b * b + 4 * a * C))
}
function ammineSD(ion, L) {
  const betas = AMMINE[ion]
  if (!betas || !(L > 0)) return [0, 0]
  let S = 0; let D = 0; let Li = 1
  for (let i = 0; i < betas.length; i += 1) { Li *= L; const t = betas[i] * Li; S += t; D += (i + 1) * t }
  return [S, D]
}
function solveFreeNH3(conc, h) {
  const N = conc.NH3 || 0
  if (!(N > 0)) return 0
  const metals = Object.keys(AMMINE).filter(m => (conc[m] || 0) > 0)
  if (!metals.length) return N * KA_NH4 / (KA_NH4 + h)
  const top = Math.log10(N * KA_NH4 / (KA_NH4 + h))
  const f = lg => {
    const L = 10 ** lg
    let bound = 0
    for (const m of metals) { const [S, D] = ammineSD(m, L); bound += freeMetalIndep(m, conc[m], h, S) * D }
    return L * (1 + h / KA_NH4) + bound - N
  }
  if (f(top) <= 0) return 10 ** top
  let lo = Math.min(-30, top - 20); let hi = top
  for (let i = 0; i < 80; i += 1) { const mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid }
  return 10 ** ((lo + hi) / 2)
}
function chargeBalanceIndep(conc, h) {
  const L = solveFreeNH3(conc, h)
  let sum = h - KW / h
  for (const [ion, c] of Object.entries(conc)) {
    if (!(c > 0)) continue
    if (ion === 'SO4') sum -= c * (1 + KA_SO4 / (KA_SO4 + h))
    else if (ion === 'OAc') sum -= c * KA_OAC / (KA_OAC + h)
    else if (ion === 'NH3') sum += L * h / KA_NH4
    else if (ion === 'CO3') {
      const D = h * h + KA1_CO3 * h + KA1_CO3 * KA2_CO3
      sum -= c * (KA1_CO3 * h + 2 * KA1_CO3 * KA2_CO3) / D
    }
    else if (ion in ION_Z) {
      sum += ION_Z[ion] * c
      if (HYD_KA[ion]) {
        let x
        if (ion === 'Fe3+' && (conc['SCN-'] || 0) > 0) {
          const Cs = conc['SCN-']
          const b = 1 + HYD_KA['Fe3+'] / h
          const B = b + SCN_K1 * (Cs + c)
          const y = (2 * Cs * c) / (B / SCN_K1 + Math.sqrt(Math.max(0, (B / SCN_K1) ** 2 - 4 * Cs * c)))
          x = (c - y) / b
        }
        else {
          const [S] = ammineSD(ion, L)
          x = freeMetalIndep(ion, c, h, S)
        }
        sum -= x * HYD_KA[ion] / h + (ion === 'Cu2+' ? 2 * DIMER_CU * x * x / (h * h) : 0)
      }
    }
  }
  return sum
}
function solveHIndep(conc) {
  let lo = -16; let hi = 1.5
  for (let i = 0; i < 90; i += 1) {
    const mid = (lo + hi) / 2
    if (chargeBalanceIndep(conc, 10 ** mid) > 0) hi = mid
    else lo = mid
  }
  return 10 ** ((lo + hi) / 2)
}

// ── FREE-mode bench driver (dispatch only, independent accounting) ───────
function createBench(seed = 1) {
  const sim = createSim(seed)
  const tracked = { el: {}, volML: 0, trackStrict: true }

  const addReagentAccounting = (reagent, qty) => {
    const info = STOCK[reagent]
    if (!info) return
    if (info.kind === 'solid') {
      const mol = qty / info.mm
      for (const [el, n] of Object.entries(info.el)) tracked.el[el] = (tracked.el[el] || 0) + n * mol
    }
    else {
      tracked.volML += qty
      if (info.kind === 'solution') {
        const mol = info.M * qty / 1000
        for (const [el, n] of Object.entries(info.el)) tracked.el[el] = (tracked.el[el] || 0) + n * mol
      }
    }
  }

  const dispatch = (cmd, opts = {}) => {
    const rec = opts.record ?? true
    const confirmed = opts.confirmed ?? false
    let stockVolBefore = 0
    let stockReagent = null
    let toolRoom = 0
    if ((cmd.type === 'pourExact' || cmd.type === 'aspirate') && cmd.from) {
      const src = byId(sim.state, cmd.from)
      if (src?.stock) {
        stockVolBefore = volumeOf(src)
        stockReagent = src.reagent
        if (cmd.type === 'aspirate') {
          const t = byId(sim.state, cmd.tool)
          const cap = t?.type === 'dropper' ? 2 : t?.type === 'pipette' ? 10 : t?.type === 'burette' ? 25 : 0
          const cur = Object.values(t?.contents?.liquids || {}).reduce((s, v) => s + v, 0)
          toolRoom = Math.max(0, cap - cur)
        }
      }
    }
    const res = sim.dispatch(cmd, { confirmed, record: rec })
    if (res.ok) {
      if (cmd.type === 'add' && cmd.equipmentType === 'burette' && cmd.reagent) addReagentAccounting(cmd.reagent, 25)
      if (cmd.type === 'addReagentTo') addReagentAccounting(cmd.reagent, cmd.mL)
      if (cmd.type === 'pick') addReagentAccounting(cmd.reagent, cmd.massG)
      if (cmd.type === 'pourExact' && stockReagent) addReagentAccounting(stockReagent, Math.min(cmd.mL, stockVolBefore))
      if (cmd.type === 'aspirate' && stockReagent) addReagentAccounting(stockReagent, Math.min(cmd.mL, toolRoom, stockVolBefore))
      if (cmd.type === 'remove' || cmd.type === 'cleanup' || cmd.type === 'replace') tracked.trackStrict = false
    }
    return res
  }

  const ok = (cmd, opts = {}) => {
    const r = dispatch(cmd, opts)
    assert.equal(r.outcome, 'APPLIED', `Command ${cmd.type} failed: ${r.outcome} ${JSON.stringify(r.verdict)}`)
    return r
  }

  const put = (equipmentType, x, extra = {}) => {
    const r = ok({
      type: 'add',
      equipmentType,
      x,
      y: extra.y ?? 0,
      ...(extra.reagent ? { reagent: extra.reagent } : {}),
      ...(extra.label ? { label: extra.label } : {})
    })
    return byId(sim.state, r.id)
  }

  const fill = (vessel, reagent, mL, opts = {}) => ok({ type: 'addReagentTo', id: vessel.id, reagent, mL }, opts)

  const dropSolid = (vessel, reagent, massG, opts = {}) => {
    const v = byId(sim.state, vessel.id)
    const toolType = STOCK[reagent].tool
    const tool = put(toolType, v.x, { y: (v.y || 0) + 140 })
    ok({ type: 'pick', tool: tool.id, reagent, massG }, { confirmed: true, ...opts })
    const relRes = ok({ type: 'release', tool: tool.id }, { confirmed: true, ...opts })
    return { solid: byId(sim.state, relRes.id), tool }
  }

  const obj = id => byId(sim.state, id)
  const s = () => sim.state
  const desc = id => describe(sim.state, id)
  const hasEvent = pred => sim.state.events.some(pred)
  const hasLog = re => sim.state.log.some(e => re.test(e.text))

  return { sim, tracked, dispatch, ok, put, fill, dropSolid, obj, s, desc, hasEvent, hasLog }
}

function verifyInvariants(bench, { skipStrict = false } = {}) {
  const st = bench.s()
  const invErr = checkInvariants(st)
  assert.equal(invErr, null, `checkInvariants failed: ${invErr}`)

  for (const o of st.objects) {
    if (o.stock || !o.contents || o.pH == null) continue
    const V = ((o.contents.liquids.water || 0) + (o.contents.liquids.ethanol || 0)) / 1000
    if (V < 1e-6) continue
    const conc = {}
    let scale = 1e-3
    for (const [ion, mol] of Object.entries(o.contents.ions)) {
      if (mol > 0) { conc[ion] = mol / V; scale += mol / V }
    }
    const h = 10 ** -o.pH
    scale += h + KW / h
    if (!o.dirty) {
      const qNet = chargeBalanceIndep(conc, h)
      assert.ok(Math.abs(qNet) <= 1e-4 * scale + 1e-7, `Charge imbalance in ${o.id}: Q_net=${qNet} at pH=${o.pH}`)
    }
    else {
      const hInd = solveHIndep(conc)
      assert.ok(Math.abs(o.pH - (-Math.log10(hInd))) < 0.25, `Inconsistent pH in ${o.id}: ${o.pH} vs ${-Math.log10(hInd)}`)
    }
  }

  if (skipStrict || !bench.tracked.trackStrict) return

  const input = { ...bench.tracked.el }
  if (st.co2Used > 0) input.C = (input.C || 0) + st.co2Used
  const rawOut = benchInventory(st)
  const out = {}
  for (const [el, mol] of Object.entries(rawOut)) if (el !== 'H' && el !== 'O') out[el] = mol
  if (st.gas.CO2 > 0) out.C = (out.C || 0) + st.gas.CO2
  if (st.gas.Cl2 > 0) out.Cl = (out.Cl || 0) + 2 * st.gas.Cl2
  for (const el of new Set([...Object.keys(input), ...Object.keys(out)])) {
    const a = input[el] || 0
    const b = out[el] || 0
    assert.ok(Math.abs(a - b) <= 1e-7 + 2e-5 * Math.max(a, b), `Element ${el} not conserved: in=${a}, out=${b}`)
  }

  let volOut = st.spill.mL || 0
  for (const o of st.objects) {
    if (o.stock || !o.contents) continue
    volOut += Object.values(o.contents.liquids || {}).reduce((acc, v) => acc + v, 0)
  }
  for (const d of st.drops) volOut += Object.values(d.parcel.liquids || {}).reduce((acc, v) => acc + v, 0)
  volOut += (st.steam || 0) / RHO_WATER
  volOut += (st.ethanolVapour || 0) / 0.785
  for (const o of st.objects) {
    if (o.type === 'solid' && o.reagent === 'na') {
      const nReacted = Math.max(0, (o.mass0 || 0) - o.massG) / MM.Na
      volOut += nReacted * 18.015 / RHO_WATER
    }
  }
  near(volOut, bench.tracked.volML, 1e-3 + 2e-4 * bench.tracked.volML, 'Volume conservation (mL)')
}

function hasOutOfModelLog(bench, vesselId = null, logStartIndex = 0) {
  const logs = bench.s().log.slice(logStartIndex)
  const logHit = logs.some(e => NOT_MODELLED_RE.test(e.text))
  const eventHit = bench.s().events.some(e => (e.outcome === 'UNSUPPORTED' || e.outcome === 'OUT_OF_MODEL_RANGE') && (!vesselId || !e.container || e.container === vesselId))
  const unsupField = vesselId ? Boolean(bench.desc(vesselId)?.unsupported) : false
  return { logHit, eventHit, unsupField, any: logHit || eventHit || unsupField }
}

function assertLoggedNotModelled(bench, vesselId, msg, logStartIndex = 0) {
  const r = hasOutOfModelLog(bench, vesselId, logStartIndex)
  assert.ok(r.logHit, `${msg} (expected a logged not-modelled message; log=${JSON.stringify(bench.s().log.slice(logStartIndex).map(e => e.text))})`)
}

// Verifies that an unconfirmed action bringing a chloride vessel under live power releases ZERO Cl2,
// either by returning needsConfirm (changing nothing) or by tripping power off + logging a warning,
// and that confirming afterwards runs electrolysis normally.
function assertInterlockThenConfirm(b, p, vessel, triggerCmd, { cl2Before = 0 } = {}) {
  const vesselCl2Before = b.desc(vessel.id).gasReleased.Cl2 || 0
  const snapBefore = snapshot(b.s())
  const logBefore = b.s().log.length

  const res = b.dispatch(triggerCmd)
  if (res.needsConfirm) {
    assert.equal(res.ok, false, 'unconfirmed dispatch must return ok=false')
    assert.equal(res.outcome, 'NEEDS_CONFIRMATION', 'unconfirmed dispatch must return NEEDS_CONFIRMATION')
    assert.equal(snapshot(b.s()), snapBefore, 'unconfirmed dispatch must change nothing')
    b.sim.runFor(5)
    assert.equal(b.s().gas.Cl2, cl2Before, 'no Cl2 may be released while unconfirmed')
    assert.equal(b.desc(vessel.id).gasReleased.Cl2 || 0, vesselCl2Before, 'no Cl2 from vessel while unconfirmed')

    const rConf = b.ok(triggerCmd, { confirmed: true })
    assert.equal(rConf.outcome, 'APPLIED')
    b.sim.runFor(15)
    if (!b.obj(p.id).on) {
      const newLogs = b.s().log.slice(logBefore)
      assert.ok(newLogs.some(e => (e.kind === 'warn' || e.kind === 'danger') && CL2_WARN_RE.test(e.text)), 'interlock trip must log a warning')
      const rRe = b.dispatch({ type: 'power', id: p.id, on: true })
      assert.equal(rRe.needsConfirm, true, 'switching power on after trip must ask confirmation')
      b.ok({ type: 'power', id: p.id, on: true }, { confirmed: true })
      b.sim.runFor(15)
    }
    assert.ok((b.desc(vessel.id).gasReleased.Cl2 || 0) > vesselCl2Before + 1e-6, 'confirmed electrolysis must release Cl2 from vessel')
    return 'confirmed-at-dispatch'
  }

  assert.equal(res.outcome, 'APPLIED', `expected NEEDS_CONFIRMATION or APPLIED, got ${res.outcome}`)
  b.sim.runFor(5)
  assert.equal(b.s().gas.Cl2, cl2Before, 'NOT ONE mole of Cl2 may be released without confirmation')
  assert.equal(b.desc(vessel.id).gasReleased.Cl2 || 0, vesselCl2Before, 'vessel must release zero Cl2 without confirmation')
  assert.equal(b.obj(p.id).on, false, 'interlock trip must switch power off')
  assert.equal(b.obj(p.id).current || 0, 0, 'current must be 0 after interlock trip')
  const newLogs = b.s().log.slice(logBefore)
  assert.ok(newLogs.some(e => (e.kind === 'warn' || e.kind === 'danger') && CL2_WARN_RE.test(e.text)), `interlock trip must log a warning; got ${JSON.stringify(newLogs)}`)

  const snapTripped = snapshot(b.s())
  const rAgain = b.dispatch({ type: 'power', id: p.id, on: true })
  assert.equal(rAgain.outcome, 'NEEDS_CONFIRMATION', 'switching on again after trip must ask confirmation')
  assert.equal(rAgain.needsConfirm, true, 'switching on again must return needsConfirm=true')
  assert.equal(snapshot(b.s()), snapTripped, 'unconfirmed restart must change nothing')
  b.sim.runFor(5)
  assert.equal(b.s().gas.Cl2, cl2Before, 'zero Cl2 after unconfirmed restart')

  b.ok({ type: 'power', id: p.id, on: true }, { confirmed: true })
  assert.equal(b.obj(p.id).on, true, 'confirmed restart turns power on')
  b.sim.runFor(15)
  assert.ok((b.desc(vessel.id).gasReleased.Cl2 || 0) > vesselCl2Before + 1e-6, 'confirmed electrolysis after trip must release Cl2')
  return 'tripped-then-confirmed'
}

// ── Test runner ──────────────────────────────────────────────────────────
let passed = 0
let failed = 0
let seedCounter = 1000

function test(group, name, fn) {
  const seed = seedCounter++
  try {
    const detail = fn(seed) || 'ok'
    passed += 1
    console.log(`PASS ${group} :: ${name} :: ${detail}`)
  }
  catch (err) {
    failed += 1
    const msg = String(err?.message || err).replace(/\r?\n/g, ' | ')
    console.log(`FAIL ${group} :: ${name} :: ${msg}`)
  }
}

// =========================================================================
// A. CHLORINE INTERLOCK
// =========================================================================
const GA = 'A-chlorine-interlock'

test(GA, 'valid-power-on-after-wiring', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'cucl2', 50)
  const el = b.put('electrodes', 200, { y: 10 })
  const p = b.put('power', 420)
  b.ok({ type: 'wire', from: p.id, to: el.id })

  const snapBefore = snapshot(b.s())
  const rUnconf = b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 })
  assert.equal(rUnconf.ok, false)
  assert.equal(rUnconf.outcome, 'NEEDS_CONFIRMATION')
  assert.equal(rUnconf.needsConfirm, true)
  assert.equal(snapshot(b.s()), snapBefore, 'unconfirmed power ON must change nothing')
  b.sim.runFor(5)
  assert.equal(b.s().gas.Cl2, 0, 'zero Cl2 before confirmation')

  b.ok({ type: 'power', id: p.id, on: true, volts: 6 }, { confirmed: true })
  b.sim.runFor(30)
  const I = (6 - CUCL2_V_DECOMP - CUCL2_V_OVER) / CUCL2_R_OHM
  const expMol = I * 30 / (2 * FARADAY)
  rel(b.s().gas.Cl2, expMol, 0.01, 'Faraday Cl2')
  rel(b.obj(el.id).cuDeposit, expMol, 0.01, 'Faraday Cu')
  verifyInvariants(b)
  return `Cl2=Cu=${(expMol * 1e3).toFixed(3)} mmol after confirmation`
})

test(GA, 'valid-wire-after-power-on', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'cucl2', 50)
  const el = b.put('electrodes', 200, { y: 10 })
  const p = b.put('power', 420)
  b.ok({ type: 'power', id: p.id, on: true, volts: 6 })
  const mode = assertInterlockThenConfirm(b, p, A, { type: 'wire', from: p.id, to: el.id })
  verifyInvariants(b)
  return mode
})

test(GA, 'valid-power-first-then-move-electrodes-into-solution', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'cucl2', 50)
  const el = b.put('electrodes', 350, { y: 90 })
  const p = b.put('power', 500)
  b.ok({ type: 'wire', from: p.id, to: el.id })
  const rPow = b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 })
  assert.equal(rPow.outcome, 'APPLIED', 'powering electrodes outside any vessel must not ask confirmation')
  b.sim.runFor(2)
  assert.equal(b.s().gas.Cl2, 0)
  const mode = assertInterlockThenConfirm(b, p, A, { type: 'move', id: el.id, x: 200, y: 10 })
  verifyInvariants(b)
  return mode
})

test(GA, 'valid-confirm-above-liquid-still-requires-confirm-while-dipped', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'cucl2', 50) // surfaceY = 33, rim = 70
  const el = b.put('electrodes', 200, { y: 90 }) // directly above vessel, NOT dipped
  const p = b.put('power', 450)
  b.ok({ type: 'wire', from: p.id, to: el.id })
  let rPow = b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 })
  if (rPow.needsConfirm) rPow = b.ok({ type: 'power', id: p.id, on: true, volts: 6 }, { confirmed: true })
  assert.equal(rPow.outcome, 'APPLIED')
  b.sim.runFor(5)
  assert.equal(b.s().gas.Cl2, 0, 'electrodes above liquid release nothing')
  const mode = assertInterlockThenConfirm(b, p, A, { type: 'move', id: el.id, x: 200, y: 10 })
  verifyInvariants(b)
  return mode
})

test(GA, 'valid-move-vessel-under-live-electrodes', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 60); b.fill(A, 'cucl2', 50)
  const el = b.put('electrodes', 240, { y: 10 })
  const p = b.put('power', 460)
  b.ok({ type: 'wire', from: p.id, to: el.id })
  const rPow = b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 })
  assert.equal(rPow.outcome, 'APPLIED', 'powering electrodes in air must not ask confirmation')
  b.sim.runFor(2)
  assert.equal(b.s().gas.Cl2, 0)
  const mode = assertInterlockThenConfirm(b, p, A, { type: 'move', id: A.id, x: 240, y: 0 })
  verifyInvariants(b)
  return mode
})

test(GA, 'valid-pour-cucl2-into-live-water-cell', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'water', 30)
  const B = b.put('beaker100', 550); b.fill(B, 'cucl2', 40)
  const el = b.put('electrodes', 200, { y: 10 })
  const p = b.put('power', 400)
  b.ok({ type: 'wire', from: p.id, to: el.id })
  const rPow = b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 })
  assert.equal(rPow.outcome, 'APPLIED', 'no confirmation asked for water')
  b.sim.runFor(2)
  assert.equal(b.s().gas.Cl2, 0)
  // Pour 20 mL 0.5 M CuCl2 into 30 mL water -> 50 mL, [Cl-] = 0.40 M, [Cu2+] = 0.20 M
  const mode = assertInterlockThenConfirm(b, p, A, { type: 'pourExact', from: B.id, to: A.id, mL: 20 })
  verifyInvariants(b)
  return mode
})

test(GA, 'valid-addReagentTo-cucl2-into-live-water-cell', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'water', 30)
  const el = b.put('electrodes', 200, { y: 10 })
  const p = b.put('power', 400)
  b.ok({ type: 'wire', from: p.id, to: el.id })
  const rPow = b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 })
  assert.equal(rPow.outcome, 'APPLIED', 'no confirmation asked for water')
  b.sim.runFor(2)
  const mode = assertInterlockThenConfirm(b, p, A, { type: 'addReagentTo', id: A.id, reagent: 'cucl2', mL: 20 })
  verifyInvariants(b)
  return mode
})

test(GA, 'valid-switch-to-second-chloride-vessel-after-confirming-first', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'cucl2', 50)
  const B = b.put('beaker100', 360); b.fill(B, 'cucl2', 50)
  const el = b.put('electrodes', 200, { y: 10 })
  const p = b.put('power', 520)
  b.ok({ type: 'wire', from: p.id, to: el.id })
  assert.equal(b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 }).needsConfirm, true)
  b.ok({ type: 'power', id: p.id, on: true, volts: 6 }, { confirmed: true })
  b.sim.runFor(10)
  const cl2FromA = b.s().gas.Cl2
  assert.ok(cl2FromA > 1e-5, 'vessel A confirmed and electrolysing')

  const mode = assertInterlockThenConfirm(b, p, B, { type: 'move', id: el.id, x: 360, y: 10 }, { cl2Before: cl2FromA })
  verifyInvariants(b)
  return `A produced ${(cl2FromA * 1e3).toFixed(3)} mmol; B ${mode}`
})

test(GA, 'valid-snapshot-restore-confirmed-and-unconfirmed', seed => {
  // Part 1: live confirmed cell A (with second unconfirmed chloride vessel B present)
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'cucl2', 50)
  const B = b.put('beaker100', 360); b.fill(B, 'cucl2', 50)
  const el = b.put('electrodes', 200, { y: 10 })
  const p = b.put('power', 520)
  b.ok({ type: 'wire', from: p.id, to: el.id })
  assert.equal(b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 }).needsConfirm, true)
  b.ok({ type: 'power', id: p.id, on: true, volts: 6 }, { confirmed: true })
  b.sim.runFor(10)
  const cl2Snap = b.s().gas.Cl2
  assert.ok(cl2Snap > 1e-5, 'confirmed cell producing Cl2 before snapshot')
  const snapConfirmed = snapshot(b.s())

  // Restore into a fresh sim: may stay confirmed OR switch itself off cleanly
  const bRestored = createBench(seed + 1)
  bRestored.sim.load(restore(snapConfirmed))
  bRestored.sim.runFor(10)
  let restoreBehavior
  if (bRestored.obj(p.id).on) {
    assert.ok(bRestored.s().gas.Cl2 > cl2Snap + 1e-5, 'confirmed restored cell staying on must run electrolysis')
    restoreBehavior = 'stayed-confirmed'
  }
  else {
    assert.equal(bRestored.s().gas.Cl2, cl2Snap, 'restored cell switching itself off must release 0 extra Cl2')
    const rRe = bRestored.dispatch({ type: 'power', id: p.id, on: true })
    assert.equal(rRe.needsConfirm, true, 'switched-off restored cell must ask confirm on restart')
    bRestored.ok({ type: 'power', id: p.id, on: true }, { confirmed: true })
    bRestored.sim.runFor(10)
    assert.ok(bRestored.s().gas.Cl2 > cl2Snap + 1e-5, 're-confirmed restored cell must run')
    restoreBehavior = 'switched-off-cleanly'
  }
  // Moving restored live cell onto unconfirmed vessel B must NEVER release Cl2 from B
  const cl2BeforeB = bRestored.s().gas.Cl2
  assertInterlockThenConfirm(bRestored, p, B, { type: 'move', id: el.id, x: 360, y: 10 }, { cl2Before: cl2BeforeB })
  verifyInvariants(bRestored, { skipStrict: true })

  // Part 2: snapshot/restore of an unconfirmed live water cell -> pouring CuCl2 must never release Cl2
  const bw = createBench(seed + 2)
  const W = bw.put('beaker100', 200); bw.fill(W, 'water', 30)
  const elW = bw.put('electrodes', 200, { y: 10 })
  const pW = bw.put('power', 420)
  bw.ok({ type: 'wire', from: pW.id, to: elW.id })
  bw.ok({ type: 'power', id: pW.id, on: true, volts: 6 })
  const snapWater = snapshot(bw.s())
  const bw2 = createBench(seed + 3)
  bw2.sim.load(restore(snapWater))
  assertInterlockThenConfirm(bw2, pW, W, { type: 'addReagentTo', id: W.id, reagent: 'cucl2', mL: 20 })
  verifyInvariants(bw2, { skipStrict: true })

  // Part 3: snapshot immediately after an unconfirmed dip before any simulation step -> must still trip with 0 Cl2
  const bu = createBench(seed + 4)
  const U = bu.put('beaker100', 200); bu.fill(U, 'cucl2', 50)
  const elU = bu.put('electrodes', 350, { y: 90 })
  const pU = bu.put('power', 500)
  bu.ok({ type: 'wire', from: pU.id, to: elU.id })
  bu.ok({ type: 'power', id: pU.id, on: true, volts: 6 })
  const rDip = bu.dispatch({ type: 'move', id: elU.id, x: 200, y: 10 })
  if (rDip.outcome === 'APPLIED') {
    const snapUnconf = snapshot(bu.s())
    const bu2 = createBench(seed + 5)
    bu2.sim.load(restore(snapUnconf))
    bu2.sim.runFor(5)
    assert.equal(bu2.s().gas.Cl2, 0, 'restored unconfirmed dipped cell must release 0 Cl2')
    assert.equal(bu2.obj(pU.id).on, false, 'restored unconfirmed dipped cell must trip power off')
    verifyInvariants(bu2, { skipStrict: true })
  }
  else {
    assert.equal(rDip.needsConfirm, true, 'unconfirmed dip blocked before state change')
  }
  return `confirmed=${restoreBehavior}, unconfirmed guarded`
})

test(GA, 'invalid-no-confirm-asked-for-water-or-cuso4', seed => {
  for (const reagent of ['water', 'cuso4']) {
    const b = createBench(seed++)
    const A = b.put('beaker100', 200); b.fill(A, reagent, 50)
    const el = b.put('electrodes', 200, { y: 10 })
    const p = b.put('power', 420)
    b.ok({ type: 'wire', from: p.id, to: el.id })
    const r = b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 })
    assert.equal(r.outcome, 'APPLIED', `${reagent}: must NOT ask confirmation (got ${r.outcome})`)
    assert.ok(!r.needsConfirm, `${reagent}: needsConfirm must be falsy`)
    b.sim.runFor(10)
    assert.equal(b.s().gas.Cl2, 0, `${reagent}: zero Cl2`)
    verifyInvariants(b)
  }
  return 'water & CuSO4 need no confirmation'
})

test(GA, 'invalid-zero-and-below-decomposition-voltage', seed => {
  for (const volts of [0, 1.0, 1.2]) {
    const b = createBench(seed++)
    const A = b.put('beaker100', 200); b.fill(A, 'cucl2', 50)
    const el = b.put('electrodes', 200, { y: 10 })
    const p = b.put('power', 420)
    b.ok({ type: 'wire', from: p.id, to: el.id })
    b.ok({ type: 'power', id: p.id, on: true, volts }, { confirmed: true })
    b.sim.runFor(20)
    assert.equal(b.obj(p.id).current || 0, 0, `${volts} V: I must be 0`)
    assert.equal(b.s().gas.Cl2, 0, `${volts} V: 0 Cl2`)
    assert.equal(b.obj(el.id).cuDeposit || 0, 0, `${volts} V: 0 Cu`)
    verifyInvariants(b)
  }
  return '0 V, 1.0 V, 1.2 V release nothing'
})

test(GA, 'invalid-electrodes-above-liquid-release-nothing', seed => {
  for (const elY of [50, 90]) { // beaker100 with 50 mL has surfaceY = 33 mm, rim = 70 mm
    const b = createBench(seed++)
    const A = b.put('beaker100', 200); b.fill(A, 'cucl2', 50)
    assert.ok(surfaceY(b.obj(A.id)) < elY, 'electrodes genuinely above liquid surface')
    const el = b.put('electrodes', 200, { y: elY })
    const p = b.put('power', 420)
    b.ok({ type: 'wire', from: p.id, to: el.id })
    b.ok({ type: 'power', id: p.id, on: true, volts: 6 }, { confirmed: true })
    b.sim.runFor(20)
    assert.equal(b.obj(p.id).current || 0, 0, `y=${elY}: I=0`)
    assert.equal(b.s().gas.Cl2, 0, `y=${elY}: 0 Cl2`)
    assert.equal(b.obj(el.id).cuDeposit || 0, 0, `y=${elY}: 0 Cu`)
    verifyInvariants(b)
  }
  return 'y=50 & y=90 above surface release nothing'
})

test(GA, 'invalid-unconfirmed-and-out-of-range-dispatch-no-effect', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'cucl2', 50)
  const el = b.put('electrodes', 200, { y: 10 })
  const p = b.put('power', 420)
  b.ok({ type: 'wire', from: p.id, to: el.id })

  const snap0 = snapshot(b.s())
  const rUnconf = b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 })
  assert.equal(rUnconf.outcome, 'NEEDS_CONFIRMATION')
  assert.equal(snapshot(b.s()), snap0, 'unconfirmed dispatch must leave entire state bit-identical')

  const rNeg = b.dispatch({ type: 'power', id: p.id, on: true, volts: -2 }, { confirmed: true })
  assert.equal(rNeg.outcome, 'INVALID_INPUT', 'negative voltage must be INVALID_INPUT')
  assert.equal(snapshot(b.s()), snap0, 'INVALID_INPUT must leave state bit-identical')

  const rHigh = b.dispatch({ type: 'power', id: p.id, on: true, volts: 15 }, { confirmed: true })
  assert.equal(rHigh.outcome, 'SAFETY_BLOCKED', '> 12 V must be SAFETY_BLOCKED')
  b.sim.runFor(5)
  assert.equal(b.s().gas.Cl2, 0, 'blocked voltage releases 0 Cl2')
  verifyInvariants(b)
  return 'unconfirmed, -2 V, 15 V all rejected cleanly'
})

test(GA, 'out-of-model-nacl-only-no-cu2', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'nacl', 50) // 0.5 M NaCl: Cl- present, NO Cu2+
  const el = b.put('electrodes', 200, { y: 10 })
  const p = b.put('power', 420)
  b.ok({ type: 'wire', from: p.id, to: el.id })
  const r = b.dispatch({ type: 'power', id: p.id, on: true, volts: 6 })
  if (r.needsConfirm) b.ok({ type: 'power', id: p.id, on: true, volts: 6 }, { confirmed: true })
  else assert.equal(r.outcome, 'APPLIED')
  b.sim.runFor(30)
  assert.equal(b.s().gas.Cl2, 0, 'NaCl only must release 0 Cl2 in this engine')
  assert.equal(b.obj(el.id).cuDeposit || 0, 0, 'no Cu deposit')
  assert.equal(b.obj(p.id).current || 0, 0, 'current must be 0')
  const statusSaysNotModelled = NOT_MODELLED_RE.test(b.obj(p.id).status || '')
  const logOrEvent = hasOutOfModelLog(b, A.id).any
  assert.ok(statusSaysNotModelled || logOrEvent, `NaCl electrolysis must say it is not modelled (status=${JSON.stringify(b.obj(p.id).status)})`)
  verifyInvariants(b)
  return `Cl2=0, status/log states not modelled`
})

// =========================================================================
// B. Zn/Fe WITH CuSO4 + HNO3
// =========================================================================
const GB = 'B-metal-cuso4-hno3'

test(GB, 'out-of-model-zn-cuso4-hno3', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  b.fill(A, 'cuso4', 20) // 10 mmol Cu2+, 10 mmol SO4
  b.fill(A, 'hno3', 20) // 10 mmol NO3- (0.25 M > 0.01 M), [H+] ≈ 0.045 M > 1e-3 M
  const { solid } = b.dropSolid(A, 'zn', 0.5)
  b.sim.runFor(20)
  assert.equal(b.obj(solid.id).coat.Cu || 0, 0, 'Zn in CuSO4+HNO3 must not plate Cu')
  assert.equal(b.obj(solid.id).massG, 0.5, 'Zn mass must remain unchanged when reaction is not modelled')
  assert.equal(b.s().gas.H2, 0, 'no H2 may be released in HNO3')
  assert.equal(b.desc(A.id).gasReleased.H2 || 0, 0, 'vessel must release 0 H2')
  near(b.desc(A.id).dissolved['Cu2+'], 10e-3, 1e-7, 'Cu2+ unchanged')
  assertLoggedNotModelled(b, A.id, 'Zn + CuSO4 + HNO3 must log not modelled')
  verifyInvariants(b)
  return '0 Cu, 0 H2, not-modelled logged'
})

test(GB, 'out-of-model-fe-cuso4-hno3', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  b.fill(A, 'cuso4', 20)
  b.fill(A, 'hno3', 20)
  const { solid } = b.dropSolid(A, 'fe', 2.0)
  b.sim.runFor(20)
  assert.equal(b.obj(solid.id).coat.Cu || 0, 0, 'Fe in CuSO4+HNO3 must not plate Cu')
  assert.equal(b.obj(solid.id).massG, 2.0, 'Fe mass must remain unchanged')
  assert.equal(b.s().gas.H2, 0, 'no H2 may be released in HNO3')
  assert.equal(b.desc(A.id).gasReleased.H2 || 0, 0, 'vessel must release 0 H2')
  near(b.desc(A.id).dissolved['Cu2+'], 10e-3, 1e-7, 'Cu2+ unchanged')
  assertLoggedNotModelled(b, A.id, 'Fe + CuSO4 + HNO3 must log not modelled')
  verifyInvariants(b)
  return '0 Cu, 0 H2, not-modelled logged'
})

test(GB, 'out-of-model-zn-cuso4-hno3-near-threshold', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  // 5 mL 0.5 M CuSO4 (2.5 mmol SO4) + 1 mL 0.5 M HNO3 (0.5 mmol NO3-/H+) + 14 mL water -> V=20 mL:
  // [NO3-] = 0.025 M > 0.01 M; [H+] solves h + 0.125*h/(0.01+h) = 0.025 -> h ≈ 2.24e-3 M > 1e-3 M
  b.fill(A, 'cuso4', 5)
  b.fill(A, 'hno3', 1)
  b.fill(A, 'water', 14)
  const { solid } = b.dropSolid(A, 'zn', 0.5)
  b.sim.runFor(20)
  assert.equal(b.obj(solid.id).coat.Cu || 0, 0, 'near-threshold HNO3 must block Cu plating')
  assert.equal(b.s().gas.H2, 0, 'near-threshold HNO3 must release 0 H2')
  assertLoggedNotModelled(b, A.id, 'near-threshold Zn + CuSO4 + HNO3 must log not modelled')
  verifyInvariants(b)
  return '[NO3-]=0.025 M, [H+]≈2.2 mM: blocked & logged'
})

test(GB, 'valid-zn-cuso4-alone-stoichiometric', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  b.fill(A, 'cuso4', 40) // 20 mmol Cu2+
  const { solid } = b.dropSolid(A, 'zn', 0.5)
  b.sim.runFor(60)
  const zn = b.obj(solid.id)
  const xi = (0.5 - zn.massG) / MM.Zn
  assert.ok(xi > 1e-4, `Zn must displace Cu (ξ=${xi})`)
  rel(zn.coat.Cu, xi, 1e-3, 'Cu coat = Δn(Zn)')
  rel(b.desc(A.id).dissolved['Zn2+'], xi, 1e-3, 'Zn2+ = Δn(Zn)')
  rel(b.desc(A.id).dissolved['Cu2+'], 20e-3 - xi, 1e-3, 'Cu2+ remaining')
  assert.equal(b.s().gas.H2, 0, 'no H2 in CuSO4 alone')
  verifyInvariants(b)
  return `ξ=${(xi * 1e3).toFixed(3)} mmol stoichiometric`
})

test(GB, 'valid-fe-cuso4-alone-stoichiometric', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  b.fill(A, 'cuso4', 40) // 20 mmol Cu2+
  const { solid } = b.dropSolid(A, 'fe', 2.0)
  b.sim.runFor(60)
  const fe = b.obj(solid.id)
  const xi = (2.0 - fe.massG) / MM.Fe
  assert.ok(xi > 1e-4, `Fe must displace Cu (ξ=${xi})`)
  rel(fe.coat.Cu, xi, 1e-3, 'Cu coat = Δn(Fe)')
  rel(b.desc(A.id).dissolved['Fe2+'], xi, 1e-3, 'Fe2+ = Δn(Fe)')
  rel(b.desc(A.id).dissolved['Cu2+'], 20e-3 - xi, 1e-3, 'Cu2+ remaining')
  assert.equal(b.s().gas.H2, 0, 'no H2 in CuSO4 alone')
  verifyInvariants(b)
  return `ξ=${(xi * 1e3).toFixed(3)} mmol stoichiometric`
})

test(GB, 'valid-zn-cuso4-neutral-nitrate-still-plates', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  // 20 mL CuSO4 + 20 mL water + 0.5 g KNO3 -> [NO3-] ≈ 0.12 M > 0.01 M, but neutral ([H+] ≈ 1.6e-4 M < 1e-3 M)
  b.fill(A, 'cuso4', 20)
  b.fill(A, 'water', 20)
  b.dropSolid(A, 'kno3-s', 0.5)
  b.sim.runFor(15) // dissolve KNO3
  const { solid } = b.dropSolid(A, 'zn', 0.5)
  b.sim.runFor(45)
  const zn = b.obj(solid.id)
  const xi = (0.5 - zn.massG) / MM.Zn
  assert.ok(xi > 1e-4, 'neutral KNO3 + CuSO4 must still allow Zn + Cu2+ displacement')
  rel(zn.coat.Cu, xi, 1e-3, 'stoichiometric Cu coat')
  assert.equal(b.s().gas.H2, 0, 'no H2')
  verifyInvariants(b)
  return `neutral NO3-: ξ=${(xi * 1e3).toFixed(3)} mmol plated`
})

test(GB, 'invalid-wrong-tool-mass-limits-and-cu-in-cuso4', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'cuso4', 30)
  const sp = b.put('spatula', 200, { y: 140 })
  assert.equal(b.dispatch({ type: 'pick', tool: sp.id, reagent: 'zn', massG: 0.5 }, { confirmed: true }).outcome, 'SAFETY_BLOCKED', 'spatula cannot pick Zn')
  const tg = b.put('tongs', 200, { y: 140 })
  assert.equal(b.dispatch({ type: 'pick', tool: tg.id, reagent: 'zn', massG: 10 }, { confirmed: true }).outcome, 'SAFETY_BLOCKED', 'Zn > maxMass blocked')
  const snap0 = snapshot(b.s())
  assert.equal(b.dispatch({ type: 'pick', tool: tg.id, reagent: 'zn', massG: -1 }, { confirmed: true }).outcome, 'INVALID_INPUT', 'negative mass invalid')
  assert.equal(snapshot(b.s()), snap0, 'INVALID_INPUT changes nothing')

  // Negative chemistry control: Cu in CuSO4 does nothing
  const { solid } = b.dropSolid(A, 'cu', 1.0)
  b.sim.runFor(10)
  assert.equal(b.obj(solid.id).massG, 1.0, 'Cu unchanged in CuSO4')
  assert.deepEqual(b.obj(solid.id).coat, {}, 'no coat on Cu')
  verifyInvariants(b)
  return 'tool/mass guards & Cu+CuSO4 no-op OK'
})

// =========================================================================
// C. Mg, Zn, Fe, Cu WITH IODINE SOLUTION
// =========================================================================
const GC = 'C-metal-iodine'

for (const [metal, massG] of [['mg', 0.05], ['zn', 0.5], ['fe', 1.0], ['cu', 1.0]]) {
  test(GC, `out-of-model-${metal}-with-iodine`, seed => {
    const b = createBench(seed)
    const A = b.put('beaker100', 200)
    b.fill(A, 'iodine', 30) // 0.01 M I2 + 0.05 M KI
    const { solid } = b.dropSolid(A, metal, massG)
    b.sim.runFor(10)
    assert.equal(b.hasLog(NO_REACTION_RE), false, `${metal} + iodine must NOT claim "Không có phản ứng"`)
    assert.equal(b.hasEvent(e => e.outcome === 'NO_REACTION_UNDER_MODELED_CONDITIONS'), false, `${metal} + iodine must NOT emit NO_REACTION event`)
    assertLoggedNotModelled(b, A.id, `${metal} + iodine must say not modelled`)
    assert.equal(b.obj(solid.id).massG, massG, `${metal} mass must not be invented`)
    assert.deepEqual(b.obj(solid.id).coat, {}, 'no invented coat')
    verifyInvariants(b)
    return `${metal} + I2: not-modelled, no false "Không có phản ứng"`
  })
}

test(GC, 'valid-cu-in-znso4-says-no-reaction', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  b.fill(A, 'znso4', 30)
  const { solid } = b.dropSolid(A, 'cu', 1.0)
  b.sim.runFor(10)
  assert.ok(b.hasLog(NO_REACTION_RE), 'Cu in ZnSO4 must log "Không có phản ứng"')
  assert.ok(b.hasEvent(e => e.outcome === 'NO_REACTION_UNDER_MODELED_CONDITIONS'), 'Cu in ZnSO4 must emit NO_REACTION event')
  assert.equal(hasOutOfModelLog(b, A.id).any, false, 'Cu in ZnSO4 must not be flagged not-modelled')
  assert.equal(b.obj(solid.id).massG, 1.0, 'Cu unchanged')
  assert.deepEqual(b.obj(solid.id).coat, {}, 'no coat')
  verifyInvariants(b)
  return 'Cu + ZnSO4 -> Không có phản ứng'
})

test(GC, 'valid-zn-in-ki-alone-says-no-reaction', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  b.fill(A, 'ki', 30) // KI alone (no I2): Zn cannot reduce K+
  const { solid } = b.dropSolid(A, 'zn', 0.5)
  b.sim.runFor(10)
  assert.ok(b.hasLog(NO_REACTION_RE), 'Zn in KI (no I2) must log "Không có phản ứng"')
  assert.equal(hasOutOfModelLog(b, A.id).any, false, 'Zn in KI alone must not be flagged not-modelled')
  assert.equal(b.obj(solid.id).massG, 0.5, 'Zn unchanged')
  verifyInvariants(b)
  return 'Zn + KI (no I2) -> Không có phản ứng'
})

test(GC, 'invalid-mg-over-limit-and-unknown-reagent', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  const snap0 = snapshot(b.s())
  assert.equal(b.dispatch({ type: 'addReagentTo', id: A.id, reagent: 'iodine-unknown', mL: 10 }).outcome, 'INVALID_INPUT')
  assert.equal(snapshot(b.s()), snap0, 'unknown reagent changes nothing')
  const tg = b.put('tongs', 200, { y: 140 })
  assert.equal(b.dispatch({ type: 'pick', tool: tg.id, reagent: 'mg', massG: 1.0 }, { confirmed: true }).outcome, 'SAFETY_BLOCKED', 'Mg > 0.5 g blocked')
  verifyInvariants(b)
  return 'invalid reagent & Mg mass limit rejected'
})

// =========================================================================
// D. HEAT OF NEUTRALISATION / MIXING
// =========================================================================
const GD = 'D-neutralisation-heat'

test(GD, 'valid-nahco3-hcl-does-not-warm', seed => {
  for (const reverse of [false, true]) {
    const b = createBench(seed++)
    const A = b.put('beaker100', 200)
    if (!reverse) { b.fill(A, 'nahco3', 20); b.fill(A, 'hcl', 20) }
    else { b.fill(A, 'hcl', 20); b.fill(A, 'nahco3', 20) }
    const dT0 = b.desc(A.id).T - ROOM_T
    assert.ok(dT0 < 0.3, `NaHCO3+HCl (${reverse ? 'HCl first' : 'NaHCO3 first'}) warmed immediately by ${dT0.toFixed(3)} K (>= 0.3 K)`)
    b.sim.runFor(10)
    const dT10 = b.desc(A.id).T - ROOM_T
    assert.ok(dT10 < 0.3, `NaHCO3+HCl warmed after 10 s by ${dT10.toFixed(3)} K (>= 0.3 K)`)
    assert.ok((b.desc(A.id).gasReleased.CO2 || 0) > 5e-3, 'CO2 must still evolve')
    verifyInvariants(b)
  }
  return 'both orders ΔT < 0.3 K, CO2 evolved'
})

test(GD, 'valid-na2co3-hcl-does-not-warm', seed => {
  const cases = [
    ['1:2-carb-first', [['na2co3', 20], ['hcl', 16]], true],
    ['1:1-to-hco3', [['na2co3', 20], ['hcl', 8]], false],
    ['excess-hcl-first', [['hcl', 20], ['na2co3', 20]], true]
  ]
  const details = []
  for (const [tag, steps, expectCO2] of cases) {
    const b = createBench(seed++)
    const A = b.put('beaker100', 200)
    for (const [r, mL] of steps) b.fill(A, r, mL)
    const dT0 = b.desc(A.id).T - ROOM_T
    assert.ok(dT0 < 0.3, `Na2CO3+HCl (${tag}) warmed immediately by ${dT0.toFixed(3)} K (>= 0.3 K)`)
    b.sim.runFor(10)
    const dT10 = b.desc(A.id).T - ROOM_T
    assert.ok(dT10 < 0.3, `Na2CO3+HCl (${tag}) warmed after 10 s by ${dT10.toFixed(3)} K (>= 0.3 K)`)
    if (expectCO2) assert.ok((b.desc(A.id).gasReleased.CO2 || 0) > 1e-3, `${tag}: CO2 must evolve`)
    verifyInvariants(b)
    details.push(`${tag}:ΔT=${dT0.toFixed(3)}K`)
  }
  return details.join(', ')
})

test(GD, 'valid-strong-acid-strong-base-closed-form-dT', seed => {
  // 1) Equimolar: 20 mL 0.5 M HCl + 20 mL 0.5 M NaOH -> n = 10 mmol in 40 mL beaker100
  const b1 = createBench(seed)
  const A1 = b1.put('beaker100', 200)
  b1.fill(A1, 'hcl', 20); b1.fill(A1, 'naoh', 20)
  b1.sim.runFor(0.2)
  const C1 = 40 * RHO_WATER * CP_WATER + BEAKER100_GLASS_G * CP_GLASS
  const expDT1 = (10e-3 * DH_NEUT) / C1
  near(b1.desc(A1.id).T - ROOM_T, expDT1, 0.10, 'HCl+NaOH closed-form ΔT')
  near(b1.desc(A1.id).pH, 7.0, 0.02, 'HCl+NaOH equiv pH')
  verifyInvariants(b1)

  // 2) Limiting base: 15 mL 0.5 M HNO3 + 10 mL 0.5 M KOH -> n = 5 mmol in 25 mL beaker100
  const b2 = createBench(seed + 1)
  const A2 = b2.put('beaker100', 200)
  b2.fill(A2, 'hno3', 15); b2.fill(A2, 'koh', 10)
  b2.sim.runFor(0.2)
  const C2 = 25 * RHO_WATER * CP_WATER + BEAKER100_GLASS_G * CP_GLASS
  const expDT2 = (5e-3 * DH_NEUT) / C2
  near(b2.desc(A2.id).T - ROOM_T, expDT2, 0.10, 'HNO3+KOH closed-form ΔT')
  verifyInvariants(b2)
  return `HCl+NaOH ΔT=${(b1.desc(A1.id).T - ROOM_T).toFixed(2)}K (exp ${expDT1.toFixed(2)}K), HNO3+KOH ΔT=${(b2.desc(A2.id).T - ROOM_T).toFixed(2)}K (exp ${expDT2.toFixed(2)}K)`
})

test(GD, 'valid-nh3-hcl-warms', seed => {
  const dTs = []
  for (const reverse of [false, true]) {
    const b = createBench(seed++)
    const A = b.put('beaker100', 200)
    if (!reverse) { b.fill(A, 'nh3', 20); b.fill(A, 'hcl', 20) }
    else { b.fill(A, 'hcl', 20); b.fill(A, 'nh3', 20) }
    b.sim.runFor(0.2)
    const dT = b.desc(A.id).T - ROOM_T
    // 10 mmol NH3 + 10 mmol HCl in 40 mL beaker100: real ΔH ≈ -52.2 kJ/mol (~+2.4 K), engine ΔH = -55.84 kJ/mol (~+2.57 K)
    assert.ok(dT > 1.5 && dT < 3.5, `NH3+HCl (${reverse ? 'HCl first' : 'NH3 first'}) must warm clearly: ΔT=${dT.toFixed(3)} K`)
    near(b.desc(A.id).pH, -Math.log10(Math.sqrt(KA_NH4 * 0.25)), 0.05, 'NH4Cl hydrolysis pH')
    verifyInvariants(b)
    dTs.push(dT.toFixed(2))
  }
  return `ΔT=${dTs.join(' / ')} K`
})

test(GD, 'valid-nh3-hcl-with-trace-carbonate-still-warms', seed => {
  const details = []
  for (const [carb, mL] of [['nahco3', 0.5], ['na2co3', 0.5]]) {
    const b = createBench(seed++)
    const A = b.put('beaker100', 200)
    b.fill(A, 'nh3', 20) // 10 mmol NH3
    b.fill(A, carb, mL) // trace carbonate: 0.25 mmol (NaHCO3) or 0.10 mmol (Na2CO3)
    b.fill(A, 'hcl', 20) // 10 mmol HCl
    b.sim.runFor(0.2)
    const dT = b.desc(A.id).T - ROOM_T
    assert.ok(dT > 1.5 && dT < 3.5, `NH3+HCl with trace ${carb} must still warm clearly: ΔT=${dT.toFixed(3)} K`)
    verifyInvariants(b)
    details.push(`+${carb}:ΔT=${dT.toFixed(2)}K`)
  }
  return details.join(', ')
})

test(GD, 'invalid-nonpositive-volume-and-neutral-salts-no-heat', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  b.fill(A, 'nacl', 20)
  const snap0 = snapshot(b.s())
  assert.equal(b.dispatch({ type: 'addReagentTo', id: A.id, reagent: 'hcl', mL: 0 }).outcome, 'INVALID_INPUT')
  assert.equal(b.dispatch({ type: 'addReagentTo', id: A.id, reagent: 'hcl', mL: -5 }).outcome, 'INVALID_INPUT')
  assert.equal(snapshot(b.s()), snap0, 'invalid volumes change nothing')

  b.fill(A, 'na2so4', 20)
  b.sim.runFor(0.5)
  near(b.desc(A.id).T, ROOM_T, 0.05, 'neutral salts produce no heat')
  verifyInvariants(b)
  return '0/-5 mL rejected; NaCl+Na2SO4 ΔT≈0'
})

test(GD, 'out-of-model-acid-base-in-ethanol-rich-solvent', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  b.fill(A, 'ethanol', 20)
  b.fill(A, 'hcl', 5)
  b.fill(A, 'naoh', 5) // 67% v/v ethanol > 10% aqueous pH limit
  b.sim.runFor(0.5)
  assert.equal(b.desc(A.id).pH, null, 'aqueous pH must be null when ethanol > 10%')
  assert.ok(hasOutOfModelLog(b, A.id).any, 'ethanol-rich solution must report out-of-model')
  verifyInvariants(b)
  return 'pH=null & out-of-model reported'
})

// =========================================================================
// E. OUT-OF-MODEL HONESTY
// =========================================================================
const GE = 'E-out-of-model-honesty'

test(GE, 'out-of-model-acidified-kmno4-ethanol', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200)
  b.fill(A, 'kmno4', 10) // 0.2 mmol MnO4-
  b.fill(A, 'h2so4', 10) // acidic (pH < 1)
  b.fill(A, 'ethanol', 1.5) // 7.0% v/v ethanol (within aqueous pH range)
  b.sim.runFor(2)
  assertLoggedNotModelled(b, A.id, 'acidified KMnO4 + ethanol must log a not-modelled message')
  verifyInvariants(b)
  return 'logged not-modelled for acidified KMnO4 + ethanol'
})

test(GE, 'out-of-model-oil-naoh-heated-above-60C', seed => {
  const b = createBench(seed)
  const burner = b.put('burner', 200)
  const A = b.put('beaker100', 400)
  b.fill(A, 'oil', 10)
  b.fill(A, 'naoh', 20)
  b.ok({ type: 'move', id: A.id, x: 200, y: 0 })
  b.ok({ type: 'burner', id: burner.id, on: true })
  for (let i = 0; i < 220 && b.obj(A.id).T < 75; i += 1) b.sim.runFor(1)
  assert.ok(b.obj(A.id).T > 60, `expected T > 60 °C, got ${b.obj(A.id).T.toFixed(1)} °C`)
  assertLoggedNotModelled(b, A.id, 'oil + NaOH heated above 60 °C must log a not-modelled message')
  verifyInvariants(b)
  return `T=${b.obj(A.id).T.toFixed(1)}°C, logged not-modelled`
})

test(GE, 'out-of-model-nahco3-heated-to-boiling', seed => {
  const b = createBench(seed)
  const burner = b.put('burner', 200)
  const A = b.put('beaker100', 400)
  b.fill(A, 'nahco3', 20)
  b.ok({ type: 'move', id: A.id, x: 200, y: 0 })
  b.ok({ type: 'burner', id: burner.id, on: true })
  for (let i = 0; i < 260 && b.obj(A.id).T < 99.5; i += 1) b.sim.runFor(1)
  b.sim.runFor(5) // hold at boiling
  assert.ok(b.obj(A.id).T >= 99, `expected boiling (~100 °C), got ${b.obj(A.id).T.toFixed(1)} °C`)
  assertLoggedNotModelled(b, A.id, 'heating NaHCO3 solution to boiling must log a not-modelled message')
  verifyInvariants(b)
  return `T=${b.obj(A.id).T.toFixed(1)}°C, logged not-modelled`
})

test(GE, 'out-of-model-water-added-to-boiled-dry-residue', seed => {
  const b = createBench(seed)
  const burner = b.put('burner', 200)
  const ev = b.put('evaporating', 400)
  b.fill(ev, 'na2so4', 1) // 0.2 mmol Na2SO4 -> 0.4 mmol Na+, 0.2 mmol SO4; all goes to dry residue
  b.ok({ type: 'move', id: ev.id, x: 200, y: 0 })
  b.ok({ type: 'burner', id: burner.id, on: true })
  for (let i = 0; i < 280 && volumeOf(b.obj(ev.id)) > 0.005; i += 1) b.sim.runFor(1)
  b.ok({ type: 'burner', id: burner.id, on: false })
  for (let i = 0; i < 400 && b.obj(ev.id).T > 60; i += 1) b.sim.runFor(1)
  assert.ok(b.obj(ev.id).T <= 60, `dish must cool below thermal shock limit (T=${b.obj(ev.id).T})`)
  rel(b.desc(ev.id).residue['Na+'] || 0, 0.4e-3, 0.02, 'Na+ residue before adding water')

  const logIdx = b.s().log.length
  b.fill(ev, 'water', 20)
  b.sim.runFor(5)
  const d = b.desc(ev.id)
  const redissolved = (d.dissolved['Na+'] || 0) > 0.35e-3 && !((d.residue['Na+'] || 0) > 1e-5)
  const loggedHonest = hasOutOfModelLog(b, ev.id, logIdx).logHit
  assert.ok(loggedHonest || redissolved, `adding water to boiled-dry residue must log not-modelled (or redissolve); residue Na+=${d.residue['Na+'] || 0}, dissolved Na+=${d.dissolved['Na+'] || 0}, newLogs=${JSON.stringify(b.s().log.slice(logIdx).map(e => e.text))}`)
  verifyInvariants(b)
  return loggedHonest ? 'logged not-modelled for residue' : 'residue redissolved cleanly'
})

test(GE, 'out-of-model-daniell-cuso4-kscn-shows-no-number', seed => {
  const b = createBench(seed)
  const A = b.put('beaker100', 200); b.fill(A, 'znso4', 50)
  const B = b.put('beaker100', 400); b.fill(B, 'cuso4', 25); b.fill(B, 'kscn', 25)
  const zn = b.dropSolid(A, 'zn', 2).solid
  const cu = b.dropSolid(B, 'cu', 2).solid
  b.sim.runFor(1)
  const v = b.put('voltmeter', 300)
  b.ok({ type: 'wire', from: v.id, to: zn.id })
  b.ok({ type: 'wire', from: v.id, to: cu.id })
  const br = b.put('bridge', 300, { y: 80 })
  b.ok({ type: 'link', id: br.id, a: A.id, b: B.id })
  b.sim.runFor(1)
  assert.equal(b.obj(v.id).reading, null, `Daniell voltmeter must show no number (null) for CuSO4/KSCN half-cell; got ${b.obj(v.id).reading}`)
  assert.ok(hasOutOfModelLog(b, B.id).any || NOT_MODELLED_RE.test(b.obj(v.id).status || ''), 'CuSO4/KSCN half-cell must report not modelled')
  verifyInvariants(b)
  return 'reading=null & not-modelled reported'
})

test(GE, 'valid-boil-dry-nh4cl-keeps-cl-residue-element-conserved', seed => {
  const b = createBench(seed)
  const burner = b.put('burner', 200)
  const ev = b.put('evaporating', 400)
  b.fill(ev, 'hcl', 0.5) // 0.25 mmol Cl-, 0.25 mmol H+
  b.fill(ev, 'nh3', 0.5) // 0.25 mmol NH3 -> 0.25 mmol NH4Cl in 1 mL
  b.ok({ type: 'move', id: ev.id, x: 200, y: 0 })
  b.ok({ type: 'burner', id: burner.id, on: true }, { confirmed: true })
  for (let i = 0; i < 300 && volumeOf(b.obj(ev.id)) > 0.005; i += 1) b.sim.runFor(1)
  b.ok({ type: 'burner', id: burner.id, on: false })
  b.sim.runFor(1)
  assert.ok(volumeOf(b.obj(ev.id)) < 0.01, `NH4Cl dish must be boiled dry (vol=${volumeOf(b.obj(ev.id))})`)
  const d = b.desc(ev.id)
  rel(d.residue['Cl-'] || 0, 0.25e-3, 0.02, 'boiled-dry NH4Cl must keep Cl- in residue')
  // Element conservation check (verifies Cl and N are both conserved on the bench)
  verifyInvariants(b)
  return `residue Cl-=${((d.residue['Cl-'] || 0) * 1e3).toFixed(3)} mmol, elements conserved`
})

test(GE, 'valid-controls-daniell-kmno4-fe2-and-boiling-water', seed => {
  // 1) Standard Daniell cell shows 1.100 V (Nernst at equal concentrations, 25 °C)
  const b1 = createBench(seed)
  const A1 = b1.put('beaker100', 200); b1.fill(A1, 'znso4', 50)
  const B1 = b1.put('beaker100', 400); b1.fill(B1, 'cuso4', 50)
  const zn1 = b1.dropSolid(A1, 'zn', 2).solid
  const cu1 = b1.dropSolid(B1, 'cu', 2).solid
  b1.sim.runFor(1)
  const v1 = b1.put('voltmeter', 300)
  b1.ok({ type: 'wire', from: v1.id, to: zn1.id })
  b1.ok({ type: 'wire', from: v1.id, to: cu1.id })
  const br1 = b1.put('bridge', 300, { y: 80 })
  b1.ok({ type: 'link', id: br1.id, a: A1.id, b: B1.id })
  b1.sim.runFor(0.5)
  near(b1.obj(v1.id).reading, 1.100, 0.005, 'standard Daniell E')
  verifyInvariants(b1)

  // 2) Acidified KMnO4 + FeSO4 (modelled redox) runs stoichiometrically with no out-of-model warning
  const b2 = createBench(seed + 1)
  const A2 = b2.put('beaker100', 200)
  b2.fill(A2, 'feso4', 5); b2.fill(A2, 'h2so4', 10); b2.fill(A2, 'kmno4', 5) // 1 mmol Fe2+, 0.1 mmol MnO4-
  b2.sim.runFor(0.5)
  rel(b2.desc(A2.id).dissolved['Mn2+'], 0.1e-3, 1e-3, 'Mn2+ = 0.1 mmol')
  rel(b2.desc(A2.id).dissolved['Fe3+'], 0.5e-3, 1e-3, 'Fe3+ = 0.5 mmol')
  assert.equal(hasOutOfModelLog(b2, A2.id).any, false, 'modelled KMnO4+FeSO4 must not log not-modelled')
  verifyInvariants(b2)

  // 3) Boiling pure water logs no out-of-model warning
  const b3 = createBench(seed + 2)
  const h3 = b3.put('burner', 200)
  const A3 = b3.put('beaker100', 400); b3.fill(A3, 'water', 20)
  b3.ok({ type: 'move', id: A3.id, x: 200, y: 0 })
  b3.ok({ type: 'burner', id: h3.id, on: true })
  for (let i = 0; i < 240 && b3.obj(A3.id).T < 99.5; i += 1) b3.sim.runFor(1)
  b3.sim.runFor(5)
  assert.ok(b3.obj(A3.id).T >= 99, 'water reached boiling')
  assert.equal(hasOutOfModelLog(b3, A3.id).any, false, 'boiling water must not log not-modelled')
  verifyInvariants(b3)
  return `Daniell=${b1.obj(v1.id).reading.toFixed(3)}V, KMnO4+Fe2+ & water boiling clean`
})

test(GE, 'invalid-nonheatable-vessel-and-self-salt-bridge', seed => {
  const b = createBench(seed)
  const burner = b.put('burner', 200)
  b.ok({ type: 'burner', id: burner.id, on: true })
  const cyl = b.put('cylinder', 450); b.fill(cyl, 'water', 20)
  assert.equal(b.dispatch({ type: 'move', id: cyl.id, x: 200, y: 0 }, { confirmed: true }).outcome, 'SAFETY_BLOCKED', 'cylinder cannot be heated')

  const A = b.put('beaker100', 350)
  const br = b.put('bridge', 350, { y: 80 })
  const snap0 = snapshot(b.s())
  assert.equal(b.dispatch({ type: 'link', id: br.id, a: A.id, b: A.id }).outcome, 'INVALID_INPUT', 'salt bridge cannot link a vessel to itself')
  assert.equal(snapshot(b.s()), snap0, 'INVALID_INPUT changes nothing')
  verifyInvariants(b)
  return 'non-heatable vessel blocked; self-bridge rejected'
})

// ── Summary & exit status ────────────────────────────────────────────────
console.log(`\nSummary: ${passed} passed, ${failed} failed (${passed + failed} total)`)
if (failed > 0) process.exit(1)
