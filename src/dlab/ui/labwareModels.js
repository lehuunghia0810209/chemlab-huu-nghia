// Blender-made meshes for six objects (source: blender/build_labware.py). Display only: chemistry, picking, dragging
// and liquid levels keep using the procedural bodies and equipment.js. If a file fails to load, the procedural body stays.
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { EQUIPMENT, halfWidthAt, innerHeight } from '../data/equipment.js'

const S = 0.01
// Each file must stay above Vite's 4 kB inline limit: a data: URL would be blocked by the CSP (connect-src 'self').
const URLS = {
  beaker100: new URL('../models/beaker100.glb', import.meta.url).href,
  beaker250: new URL('../models/beaker250.glb', import.meta.url).href,
  testTube: new URL('../models/testTube.glb', import.meta.url).href,
  flask: new URL('../models/flask.glb', import.meta.url).href,
  cylinder: new URL('../models/cylinder.glb', import.meta.url).href,
  burette: new URL('../models/burette.glb', import.meta.url).href,
  pipette: new URL('../models/pipette.glb', import.meta.url).href,
  nail: new URL('../models/nail.glb', import.meta.url).href
}
const HEAD = 3.2 // nail head radius (mm) of the 2 g model
const SHANK = 1.57 // nail shank radius (mm) of the 2 g model
const NAIL = 34 // its length (mm)
const NAIL_LEN_SCALE = 1.55 // display scale only: keeps the nail and its dry/wet copper boundary legible at bench distance
const NAIL_THICK_SCALE = 1.85

export function createLabwareModels(THREE, { high, mat, noPick, loader = new GLTFLoader() }) {
  const loads = new Map()
  const geometries = new Set()
  let disposed = false

  // Dual-contrast Fresnel glass: clear face-on, subtle refractive inner contour against a toned wall, and a crisp
  // bright grazing rim that reads against both the dark epoxy worktop and light/dark lab walls. No transmission pass.
  const glassUniforms = { uDark: { value: 0 } }
  const glass = mat(new THREE.MeshStandardMaterial({ color: 0xeaf4ff, roughness: 0.05, metalness: 0.05, transparent: true, opacity: high ? 0.05 : 0.08, envMapIntensity: 1.6, depthWrite: false }))
  glass.onBeforeCompile = sh => {
    Object.assign(sh.uniforms ||= {}, glassUniforms)
    sh.fragmentShader = `uniform float uDark;\n${sh.fragmentShader}`.replace('#include <opaque_fragment>', `float fresnel = max( 0.0, 1.0 - abs( dot( normalize( normal ), normalize( vViewPosition ) ) ) );
float edge = fresnel * fresnel;
float rim = edge * fresnel;
float innerBand = smoothstep( 0.28, 0.68, fresnel ) * ( 1.0 - smoothstep( 0.72, 0.96, fresnel ) );
vec3 darkEdge = mix( vec3( 0.10, 0.18, 0.26 ), vec3( 0.26, 0.38, 0.52 ), uDark );
vec3 brightRim = mix( vec3( 0.88, 0.95, 1.0 ), vec3( 0.80, 0.90, 1.0 ), uDark );
outgoingLight = mix( outgoingLight, darkEdge, 0.45 * innerBand );
outgoingLight = mix( outgoingLight, brightRim, min( 1.0, 0.85 * rim + 0.08 * edge ) );
diffuseColor.a = clamp( diffuseColor.a + 0.14 * innerBand + 0.6 * edge, 0.0, 0.86 );
#include <opaque_fragment>`)
  }
  glass.customProgramCacheKey = () => 'dlab-blender-glass'
  const ink = mat(new THREE.MeshBasicMaterial({ color: 0x0e2238, transparent: true, opacity: 0.96, depthWrite: false, side: THREE.DoubleSide }))
  const halo = mat(new THREE.MeshBasicMaterial({ color: 0xf8fbff, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide }))
  // Burette stopcock, clamp and pipette bulb are opaque fittings.
  const fitting = mat(new THREE.MeshStandardMaterial({ color: 0x2f6fb5, roughness: 0.45 }))
  const metal = mat(new THREE.MeshStandardMaterial({ color: 0x8b95a3, roughness: 0.35, metalness: 0.7 }))
  const rubber = mat(new THREE.MeshStandardMaterial({ color: 0xa83a32, roughness: 0.7 }))
  const look = name => typeof name !== 'string' ? null
    : name.endsWith('Glass') ? [glass, 2]
    : name.endsWith('Halo') ? [halo, 3]
    : name.endsWith('Marks') ? [ink, 4]
    : name.endsWith('Tap') ? [fitting, 0]
    : name.endsWith('Clamp') ? [metal, 0]
    : name.endsWith('Bulb') ? [rubber, 0]
    : null

  function load(key) {
    if (!loads.has(key)) {
      loads.set(key, new Promise(r => r(loader.loadAsync(URLS[key]))).then(gltf => {
        const parts = []
        gltf?.scene?.traverse(n => {
          if (!n.isMesh || !n.geometry) return
          n.geometry.userData.shared = true // one geometry for every copy on the bench
          for (const m of Array.isArray(n.material) ? n.material : [n.material]) m?.dispose?.()
          parts.push([n.name, n.geometry, n.position]) // the burette tap turns about its own origin
        })
        if (disposed) {
          for (const g of new Set(parts.map(([, g]) => g))) g.dispose()
          return []
        }
        for (const [, g] of parts) geometries.add(g)
        return parts
      }).catch(err => { console.info(`Mô hình ${key}: ${err?.message || err}; dùng hình dựng sẵn.`); return [] }))
    }
    return loads.get(key)
  }

  // Iron with the deposit the engine reports. The mesh carries a nucleation rank per vertex (equalised by area), so
  // "rank < uCoat" covers the fraction coatCoverage() gives: patches first, a full matte layer at 1, nothing at 0.
  function ironMaterial(base, uniforms = { uCoat: { value: 0 }, uCoatColor: { value: new THREE.Color() }, uWetTop: { value: 10 } }) {
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...base.map(c => c / 255), THREE.SRGBColorSpace), roughness: 0.30, metalness: high ? 0.72 : 0.42 })
    m.userData.uniforms = uniforms
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, m.userData.uniforms)
      sh.vertexShader = `attribute vec4 aRank;\nvarying float vRank;\nvarying vec3 vAt;\n${sh.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRank = aRank.r;\nvAt = position;')
      sh.fragmentShader = `uniform float uCoat;\nuniform vec3 uCoatColor;\nuniform float uWetTop;\nvarying float vRank;\nvarying vec3 vAt;
float grain( vec3 p ) { return fract( sin( dot( floor( p ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ); }\n${sh.fragmentShader}`
        .replace('#include <color_fragment>', `#include <color_fragment>
float g = 0.55 * grain( vAt * 240.0 ) + 0.45 * grain( vAt * 560.0 ); // coarse + fine rough deposit grain
float coat = uCoat <= 0.0 ? 0.0 : uCoat >= 1.0 ? 1.0 : smoothstep( -0.05, 0.05, uCoat - vRank + 0.08 * ( g - 0.5 ) );
coat *= uWetTop <= 0.0 ? 0.0 : ( 1.0 - smoothstep( uWetTop - 0.004, uWetTop + 0.004, vAt.y + 0.008 * ( g - 0.5 ) ) ); // copper only below the liquid surface
diffuseColor.rgb = mix( diffuseColor.rgb, uCoatColor * ( 0.50 + 0.65 * g ), coat );`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.94, coat );')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix( metalnessFactor, 0.12, coat );')
    }
    m.customProgramCacheKey = () => 'dlab-coated-iron-v2'
    return m
  }

  return {
    // Puts the Blender mesh over the procedural body of a node, when there is one for this object.
    async dress(node, o, done) {
      try {
        if (disposed || !node || !o || node.userData.dressed) return
        const key = o.type === 'solid' ? (o.reagent === 'fe' ? 'nail' : null) : o.stock ? null : o.type
        if (!key || !Object.hasOwn(URLS, key)) return
        const parts = await load(key)
        if (disposed || !node.parent || !parts.length || node.userData.dressed) return // view closed, object removed, or already dressed meanwhile
        if (key === 'nail' ? parts.length !== 1 : parts.some(([name]) => !look(name))) return // unexpected mesh layout: keep procedural body visible
        const { body } = node.userData
        if (!body) return
        const proxy = body.userData.proxy || []
        const added = [] // everything is built before anything is hidden: an error leaves the procedural body as it was
        let nailMesh = null
        if (key === 'nail') {
          const [, geometry] = parts[0]
          if (!geometry.attributes.aRank) geometry.setAttribute('aRank', geometry.attributes.color)
          nailMesh = new THREE.Mesh(geometry, ironMaterial(body.userData.base))
          // The drawn liquid is denser than the solution it stands for (pale tints need body), so it would wash the copper
          // out. This second pass, after the liquid and before the flocs, brings the nail back to the solution's clarity.
          const through = new THREE.Mesh(geometry, ironMaterial(body.userData.base, nailMesh.material.userData.uniforms))
          Object.assign(through.material, { transparent: true, depthWrite: false })
          through.renderOrder = 1.2
          through.raycast = noPick
          nailMesh.add(through)
          added.push(nailMesh)
        }
        else {
          for (const [name, geometry, position] of parts) {
            const [material, order] = look(name)
            const mesh = new THREE.Mesh(geometry, material)
            mesh.renderOrder = order
            mesh.raycast = noPick // the hidden procedural body takes the clicks, exactly as before
            if (position) mesh.position.copy(position)
            if (name.endsWith('Tap')) node.userData.tap = mesh
            added.push(mesh)
          }
        }
        node.userData.dressed = true
        for (const part of proxy) part.visible = false
        if (nailMesh) {
          // The new nail is picked by its own mesh: the old one is sized in other units and would catch clicks far away.
          for (const part of proxy) part.traverse(n => { n.raycast = noPick })
          node.userData.nail = nailMesh
          node.userData.through = nailMesh.children[0]
        }
        for (const mesh of added) body.add(mesh)
        done?.()
      }
      catch (err) {
        console.info(`Mô hình ${o?.type}: ${err?.message || err}; dùng hình dựng sẵn.`)
      }
    },
    setTheme(dark) {
      glassUniforms.uDark.value = dark ? 1 : 0
      ink.color.setHex(dark ? 0xf2f7ff : 0x0e2238)
      halo.color.setHex(dark ? 0x0b1524 : 0xf8fbff)
      halo.opacity = dark ? 0.88 : 0.92
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const g of geometries) g.dispose()
      geometries.clear()
    }
  }
}

// Display-scaled nail pose: visibly larger so the grey iron vs rough brown-red copper boundary reads from a distance,
// while still fitting strictly inside the vessel's cavity (chemistry and engine mass are unchanged).
export function nailPose(o, vessel) {
  const rawLen = 10 + o.massG * 12
  const def = vessel && EQUIPMENT[vessel.type]
  const poseAt = (ls, ts) => {
    let length = rawLen * ls
    let thick = Math.sqrt((o.massG / 2) / (rawLen / NAIL)) * ts
    let lx = o.lx
    if (def) {
      const H = innerHeight(def)
      const midW = halfWidthAt(def, H * 0.5)
      const maxLen = Math.min(H * 0.92 / 0.82, Math.hypot(midW * 1.6, H * 0.88))
      if (length > maxLen) length = Math.max(rawLen, maxLen)
      thick = Math.min(thick, Math.max(0.8, (midW - 1) / HEAD))
      // A thick shank next to the wall of a narrow tube would poke through it: draw it that much further in.
      const room = Math.max(0, midW - SHANK * thick - 0.5)
      if (ts > 1) lx = Math.max(-room, Math.min(room, o.lx))
    }
    const head = HEAD * thick
    const flat = Math.acos(Math.min(0.5, head / length))
    if (o.holder || !vessel) return { length, thick, lx, lean: o.holder ? 0 : flat }
    const fits = lean => [0.25, 0.5, 0.75, 1].every(t => {
      const y = Math.min(innerHeight(def), o.ly + t * length * Math.cos(lean))
      return Math.abs(lx + t * length * Math.sin(lean)) + (t === 1 ? head : SHANK * thick) * Math.cos(lean) <= halfWidthAt(def, y)
    })
    for (const side of [1, -1]) for (let a = flat; a > 0; a -= 0.01) if (fits(side * a)) return { length, thick, lx, lean: side * a }
    return fits(0) ? { length, thick, lx, lean: 0 } : null
  }
  // Display scale where the vessel has room for it, the real size where it does not.
  return poseAt(NAIL_LEN_SCALE, NAIL_THICK_SCALE) || poseAt(1, 1) || { length: rawLen, thick: 1, lx: o.lx, lean: 0 }
}

export function placeNail(node, o, vessel, coverage, coatColor) {
  const { length, thick, lean, lx } = nailPose(o, vessel)
  node.scale.setScalar(1)
  node.userData.nail.scale.set(thick, length / NAIL, thick)
  if (vessel) {
    // Follow a vessel tilted to pour (it turns about its mid-height), so the nail stays inside the glass.
    const a = -(vessel.angle || 0)
    const dy = o.ly + 2 - EQUIPMENT[vessel.type].h / 2
    node.position.set((vessel.x + lx * Math.cos(a) - dy * Math.sin(a)) * S, (vessel.y + EQUIPMENT[vessel.type].h / 2 + lx * Math.sin(a) + dy * Math.cos(a)) * S, 0)
    node.rotation.z = a - lean
  }
  else {
    node.position.set((o.holder ? o.x : o.x - length / 2) * S, (o.holder ? Math.max(0, o.y - length * 0.8) : o.y) * S, 0)
    node.rotation.z = -lean
  }
  const { through } = node.userData
  const la = vessel ? Math.min(1, vessel.vis?.displayed?.[3] ?? 1) : 1
  through.material.opacity = vessel ? Math.max(0, 1 - la * (0.65 + 0.35 * la)) : 0 // restores crisp nail contrast through coloured solutions; opaque precipitates still veil it
  through.visible = through.material.opacity > 0.02
  const { uCoat, uCoatColor, uWetTop } = node.userData.nail.material.userData.uniforms
  // Copper only as high as the solution reached (engine coatTop, which stays when the level later drops); nails from
  // older saves have none and show it all over.
  // Set while it stands in liquid and kept afterwards; a nail first drawn outside one is measured along its length.
  const dipped = vessel && Object.values(vessel.contents?.liquids || {}).some(v => v > 0.02)
  if (!(o.coatTop > 0)) uWetTop.value = 10
  else if (dipped) uWetTop.value = o.coatTop / Math.max(1, length * Math.cos(lean)) * NAIL * S
  else if (uWetTop.value > 5) uWetTop.value = o.coatTop / Math.max(1, length) * NAIL * S
  uCoat.value = coverage
  uCoatColor.value.setRGB(...coatColor.map(c => c / 255), 'srgb')
}
