<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { extension } from '../../../shared/fileKinds'

// Shows a glTF / GLB, OBJ or FBX model you can turn around with the mouse. `src` is where the bytes come from (a cdc://
// URL for a file in the workspace, or a data: URL for a version out of git); `path` only says which format it is.
// Files the model refers to (textures, .bin, .mtl) are found next to it when `src` is a cdc:// URL.
const props = defineProps<{ src: string; path: string; label?: string }>()

const host = ref<HTMLDivElement>()
const loading = ref(false)
const error = ref('')
const wireframe = ref(false)
const showGrid = ref(true)
const autoRotate = ref(false)
type Backdrop = 'checker' | 'dark' | 'light'
const backdrop = ref<Backdrop>('dark')
const backdrops: { id: Backdrop; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'checker', label: 'Checker' }
]
interface Stats {
  triangles: number
  vertices: number
  meshes: number
  materials: number
  size: string
}
const stats = ref<Stats | null>(null)
const clips = ref<string[]>([])
const clip = ref(0)
const playing = ref(true)

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let grid: THREE.GridHelper | null = null
let model: THREE.Object3D | null = null
let mixer: THREE.AnimationMixer | null = null
let actions: THREE.AnimationAction[] = []
let env: THREE.Texture | null = null
let frameId = 0
let dirty = true
let runId = 0
const clock = new THREE.Clock()
let observer: ResizeObserver | null = null

/** Folder of the file when it is served from the workspace; relative files are looked up there. */
function baseOf(src: string): string {
  if (!src.startsWith('cdc:')) return ''
  const bare = src.split('?')[0]
  return bare.slice(0, bare.lastIndexOf('/') + 1)
}

function init(): void {
  const el = host.value!
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(window.devicePixelRatio)
  renderer.setClearColor(0x000000, 0)
  el.appendChild(renderer.domElement)
  renderer.domElement.style.display = 'block'
  scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()
  scene.environment = env
  const sun = new THREE.DirectionalLight(0xffffff, 1.2)
  sun.position.set(3, 5, 4)
  scene.add(sun)
  camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000)
  camera.position.set(2, 1.5, 2)
  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.addEventListener('change', () => (dirty = true))
  observer = new ResizeObserver(resize)
  observer.observe(el)
  resize()
  loop()
}

function resize(): void {
  const el = host.value
  if (!el || !renderer || !camera) return
  const w = el.clientWidth
  const h = el.clientHeight
  if (!w || !h) return // hidden tab
  renderer.setSize(w, h)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  dirty = true
}

function loop(): void {
  frameId = requestAnimationFrame(loop)
  if (!renderer || !scene || !camera || !host.value?.clientWidth) return
  const dt = clock.getDelta()
  if (mixer && playing.value) {
    mixer.update(dt)
    dirty = true
  }
  if (controls) controls.autoRotate = autoRotate.value
  if (controls?.update(dt)) dirty = true
  if (dirty) {
    renderer.render(scene, camera)
    dirty = false
  }
}

function disposeModel(): void {
  if (model && scene) {
    scene.remove(model)
    model.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.geometry.dispose()
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose()
        m.dispose()
      }
    })
  }
  if (grid && scene) {
    scene.remove(grid)
    grid.dispose()
  }
  mixer?.stopAllAction()
  model = grid = mixer = null
  actions = []
  clips.value = []
  stats.value = null
}

async function loadObj(text: string, base: string): Promise<THREE.Object3D> {
  const loader = new OBJLoader()
  // The materials come from the .mtl file the model names (else one with its own name), when it can be found.
  if (base) {
    const named = /^\s*mtllib\s+(.+?)\s*$/m.exec(text)?.[1]
    const file = named ?? decodeURIComponent(props.path.slice(props.path.lastIndexOf('/') + 1)).replace(/\.obj$/i, '.mtl')
    try {
      const res = await fetch(base + file.split('/').map(encodeURIComponent).join('/'))
      if (res.ok) {
        const mtl = new MTLLoader()
        mtl.setResourcePath(base)
        const materials = mtl.parse(await res.text(), base)
        materials.preload()
        loader.setMaterials(materials)
      }
    } catch {
      // no usable material file: the model is shown in plain grey
    }
  }
  return loader.parse(text)
}

async function load(): Promise<void> {
  const id = ++runId
  loading.value = true
  error.value = ''
  disposeModel()
  try {
    const res = await fetch(props.src)
    if (!res.ok) throw new Error(`Could not read the file (${res.status})`)
    const ext = extension(props.path)
    const base = baseOf(props.src)
    let root: THREE.Object3D
    let found: THREE.AnimationClip[] = []
    if (ext === 'glb' || ext === 'gltf') {
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      const gltf = await loader.parseAsync(ext === 'glb' ? await res.arrayBuffer() : await res.text(), base)
      root = gltf.scene
      found = gltf.animations
    } else if (ext === 'obj') {
      root = await loadObj(await res.text(), base)
    } else if (ext === 'fbx') {
      root = new FBXLoader().parse(await res.arrayBuffer(), base)
      found = root.animations
    } else {
      throw new Error(`Cannot show .${ext} files`)
    }
    if (id !== runId) return
    show(root, found)
  } catch (e) {
    if (id === runId) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (id === runId) loading.value = false
  }
}

function show(root: THREE.Object3D, found: THREE.AnimationClip[]): void {
  if (!scene) return
  const plain = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.7, metalness: 0.1 })
  let triangles = 0
  let vertices = 0
  let meshes = 0
  const materials = new Set<THREE.Material>()
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    meshes++
    const pos = mesh.geometry.getAttribute('position')
    vertices += pos?.count ?? 0
    triangles += (mesh.geometry.index?.count ?? pos?.count ?? 0) / 3
    if (!mesh.geometry.getAttribute('normal')) mesh.geometry.computeVertexNormals()
    if (!mesh.material) mesh.material = plain
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m)
  })
  const box = new THREE.Box3().setFromObject(root)
  if (!meshes || box.isEmpty()) {
    error.value = 'The model contains no geometry.'
    return
  }
  model = root
  scene.add(root)
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  const round = (n: number): string => (n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n.toPrecision(2))
  stats.value = {
    triangles: Math.round(triangles),
    vertices,
    meshes,
    materials: materials.size,
    size: `${round(size.x)} × ${round(size.y)} × ${round(size.z)}`
  }

  const span = Math.max(size.x, size.z, 1e-6) * 2
  grid = new THREE.GridHelper(span, 20, 0x6a7280, 0x3a404b)
  grid.position.set(center.x, box.min.y, center.z)
  grid.visible = showGrid.value
  scene.add(grid)
  applyWireframe()
  frame(box)

  if (found.length) {
    mixer = new THREE.AnimationMixer(root)
    actions = found.map((c) => mixer!.clipAction(c))
    clips.value = found.map((c, i) => c.name || `Animation ${i + 1}`)
    clip.value = 0
    playClip()
  }
  dirty = true
}

/** Put the camera where the whole model is in view, looking at its middle. */
function frame(box: THREE.Box3): void {
  if (!camera || !controls) return
  const center = box.getCenter(new THREE.Vector3())
  const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-6)
  const dist = (radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.05
  camera.near = radius / 100
  camera.far = radius * 100
  camera.updateProjectionMatrix()
  controls.target.copy(center)
  camera.position.copy(center).add(new THREE.Vector3(1, 0.7, 1).normalize().multiplyScalar(dist))
  controls.update()
  dirty = true
}
function resetView(): void {
  if (model) frame(new THREE.Box3().setFromObject(model))
}

function playClip(): void {
  actions.forEach((a) => a.stop())
  actions[clip.value]?.reset().play()
}

function applyWireframe(): void {
  model?.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) (m as THREE.MeshStandardMaterial).wireframe = wireframe.value
  })
  dirty = true
}

watch(wireframe, applyWireframe)
watch(showGrid, (v) => {
  if (grid) grid.visible = v
  dirty = true
})
watch(clip, playClip)
watch(() => props.src, load)
onMounted(() => {
  init()
  void load()
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frameId)
  observer?.disconnect()
  runId++
  disposeModel()
  controls?.dispose()
  env?.dispose()
  renderer?.dispose()
  renderer?.domElement.remove()
})

const summary = computed(() =>
  stats.value
    ? `${stats.value.triangles.toLocaleString()} triangles · ${stats.value.vertices.toLocaleString()} vertices · ${stats.value.meshes} mesh${stats.value.meshes === 1 ? '' : 'es'} · ${stats.value.materials} material${stats.value.materials === 1 ? '' : 's'} · ${stats.value.size}`
    : ''
)
</script>

<template>
  <div class="mv">
    <div class="mv-bar">
      <span v-if="label" class="mv-label">{{ label }}</span>
      <label><input v-model="wireframe" type="checkbox" /> Wireframe</label>
      <label><input v-model="showGrid" type="checkbox" /> Grid</label>
      <label title="Turn the model slowly"><input v-model="autoRotate" type="checkbox" /> Rotate</label>
      <button title="Look at the whole model again" @click="resetView">Reset view</button>
      <template v-if="clips.length">
        <select v-model.number="clip" title="Animation">
          <option v-for="(c, i) in clips" :key="i" :value="i">{{ c }}</option>
        </select>
        <button @click="playing = !playing">{{ playing ? 'Pause' : 'Play' }}</button>
      </template>
      <span class="spacer"></span>
      <span class="seg" style="margin: 0" title="Background">
        <button v-for="b in backdrops" :key="b.id" :class="{ active: backdrop === b.id }" @click="backdrop = b.id">{{ b.label }}</button>
      </span>
    </div>
    <div class="mv-stage" :class="`bg-${backdrop}`">
      <div ref="host" class="mv-host"></div>
      <div v-if="loading" class="mv-note">Loading model...</div>
      <div v-else-if="error" class="mv-note error">{{ error }}</div>
      <div v-if="summary" class="mv-stats">{{ summary }}</div>
    </div>
  </div>
</template>

<style scoped>
.mv {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
}
.mv-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-alt);
  flex-wrap: wrap;
}
.mv-bar button {
  padding: 2px 10px;
}
.mv-label {
  font-weight: 600;
}
.spacer {
  flex: 1;
}
.mv-stage {
  position: relative;
  flex: 1;
  min-height: 0;
}
.mv-host {
  position: absolute;
  inset: 0;
}
.bg-dark {
  background: #0d0e11;
}
.bg-light {
  background: #e9eaec;
}
.bg-checker {
  background-color: #2a2d33;
  background-image: conic-gradient(#3a3e46 25%, transparent 0 50%, #3a3e46 0 75%, transparent 0);
  background-size: 16px 16px;
}
.mv-note {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  text-align: center;
  color: var(--fg-dim);
  pointer-events: none;
}
.mv-note.error {
  color: var(--bad);
  white-space: pre-wrap;
}
.mv-stats {
  position: absolute;
  left: 10px;
  bottom: 8px;
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.6);
  color: #ddd;
  pointer-events: none;
}
</style>
