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
  nail: new URL('../models/nail.glb', import.meta.url).href
}
const HEAD = 3.2 // nail head radius (mm) of the 2 g model
const SHANK = 1.57 // nail shank radius (mm) of the 2 g model
const NAIL = 34 // its length (mm)

export function createLabwareModels(THREE, { high, mat, noPick, loader = new GLTFLoader() }) {
  const loads = new Map()
  const geometries = new Set()
  let disposed = false

  // Thin glass on a bright wall reads by its DARK edges (refraction) and its highlights: the body is almost clear and
  // the silhouette darkens. Transmission is not used: it would hide the liquids (they are transparent objects too).
  const glass = mat(new THREE.MeshStandardMaterial({ color: 0xf2f8ff, roughness: 0.04, metalness: 0, transparent: true, opacity: high ? 0.05 : 0.08, envMapIntensity: 1.6, depthWrite: false }))
  glass.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `float fresnel = max( 0.0, 1.0 - abs( dot( normal, normalize( vViewPosition ) ) ) );
float edge = fresnel * fresnel;
outgoingLight = mix( outgoingLight, vec3( 0.07, 0.13, 0.18 ), min( 1.0, 1.3 * edge ) );
diffuseColor.a = clamp( diffuseColor.a + 0.62 * edge, 0.0, 0.8 );
#include <opaque_fragment>`)
  }
  glass.customProgramCacheKey = () => 'dlab-blender-glass'
  const ink = mat(new THREE.MeshBasicMaterial({ color: 0x1f3a57, transparent: true, depthWrite: false, side: THREE.DoubleSide }))
  const halo = mat(new THREE.MeshBasicMaterial({ color: 0xf4f8ff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }))
  const look = name => typeof name !== 'string' ? null
    : name.endsWith('Glass') ? [glass, 2]
    : name.endsWith('Halo') ? [halo, 3]
    : name.endsWith('Marks') ? [ink, 4]
    : null

  function load(key) {
    if (!loads.has(key)) {
      loads.set(key, new Promise(r => r(loader.loadAsync(URLS[key]))).then(gltf => {
        const parts = []
        gltf?.scene?.traverse(n => {
          if (!n.isMesh || !n.geometry) return
          n.geometry.userData.shared = true // one geometry for every copy on the bench
          for (const m of Array.isArray(n.material) ? n.material : [n.material]) m?.dispose?.()
          parts.push([n.name, n.geometry])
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
  function ironMaterial(base, uniforms = { uCoat: { value: 0 }, uCoatColor: { value: new THREE.Color() } }) {
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...base.map(c => c / 255), THREE.SRGBColorSpace), roughness: 0.36, metalness: high ? 0.65 : 0.35 })
    m.userData.uniforms = uniforms
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, m.userData.uniforms)
      sh.vertexShader = `attribute vec4 aRank;\nvarying float vRank;\nvarying vec3 vAt;\n${sh.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRank = aRank.r;\nvAt = position;')
      sh.fragmentShader = `uniform float uCoat;\nuniform vec3 uCoatColor;\nvarying float vRank;\nvarying vec3 vAt;
float grain( vec3 p ) { return fract( sin( dot( floor( p ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ); }\n${sh.fragmentShader}`
        .replace('#include <color_fragment>', `#include <color_fragment>
float g = 0.6 * grain( vAt * 400.0 ) + 0.4 * grain( vAt * 900.0 ); // 0.25 and 0.11 mm crystals
float coat = uCoat <= 0.0 ? 0.0 : uCoat >= 1.0 ? 1.0 : smoothstep( -0.05, 0.05, uCoat - vRank + 0.08 * ( g - 0.5 ) );
diffuseColor.rgb = mix( diffuseColor.rgb, uCoatColor * ( 0.28 + 0.36 * g ), coat );`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.7, coat );')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix( metalnessFactor, 0.35, coat );')
    }
    m.customProgramCacheKey = () => 'dlab-coated-iron'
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
          for (const [name, geometry] of parts) {
            const [material, order] = look(name)
            const mesh = new THREE.Mesh(geometry, material)
            mesh.renderOrder = order
            mesh.raycast = noPick // the hidden procedural body takes the clicks, exactly as before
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
    dispose() {
      if (disposed) return
      disposed = true
      for (const g of geometries) g.dispose()
      geometries.clear()
    }
  }
}

// Same length rule as the 2D view (solidBox); thickness follows from the mass, so the drawn volume is the real one.
// In a vessel the point stands at the engine's position and the nail leans on the wall, as far over as the cavity lets
// it (to the right, else to the left); on the bench it lies down; in the tongs it hangs.
export function nailPose(o, vessel) {
  const length = 10 + o.massG * 12
  const thick = Math.sqrt((o.massG / 2) / (length / NAIL))
  const head = HEAD * thick
  const flat = Math.acos(Math.min(0.5, head / length))
  if (o.holder || !vessel) return { length, thick, lean: o.holder ? 0 : flat }
  const def = EQUIPMENT[vessel.type]
  const fits = lean => [0.25, 0.5, 0.75, 1].every(t => {
    const y = Math.min(innerHeight(def), o.ly + t * length * Math.cos(lean))
    return Math.abs(o.lx + t * length * Math.sin(lean)) + (t === 1 ? head : SHANK * thick) * Math.cos(lean) <= halfWidthAt(def, y)
  })
  for (const side of [1, -1]) for (let a = flat; a > 0; a -= 0.01) if (fits(side * a)) return { length, thick, lean: side * a }
  return { length, thick, lean: 0 }
}

export function placeNail(node, o, vessel, coverage, coatColor) {
  const { length, thick, lean } = nailPose(o, vessel)
  node.scale.setScalar(1)
  node.userData.nail.scale.set(thick, length / NAIL, thick)
  if (vessel) {
    // Follow a vessel tilted to pour (it turns about its mid-height), so the nail stays inside the glass.
    const a = -(vessel.angle || 0)
    const dy = o.ly + 2 - EQUIPMENT[vessel.type].h / 2
    node.position.set((vessel.x + o.lx * Math.cos(a) - dy * Math.sin(a)) * S, (vessel.y + EQUIPMENT[vessel.type].h / 2 + o.lx * Math.sin(a) + dy * Math.cos(a)) * S, 0)
    node.rotation.z = a - lean
  }
  else {
    node.position.set((o.holder ? o.x : o.x - length / 2) * S, (o.holder ? Math.max(0, o.y - length * 0.8) : o.y) * S, 0)
    node.rotation.z = -lean
  }
  const { through } = node.userData
  through.material.opacity = vessel ? 1 - Math.min(1, vessel.vis.displayed?.[3] ?? 1) : 0 // shares the first pass's look; opaque liquids still hide it
  through.visible = through.material.opacity > 0.02
  const { uCoat, uCoatColor } = node.userData.nail.material.userData.uniforms
  uCoat.value = coverage
  uCoatColor.value.setRGB(...coatColor.map(c => c / 255), 'srgb')
}
