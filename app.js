import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* ---------------- Core Setup ---------------- */
const viewport = document.getElementById('viewport');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#1b1b24');

const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 5000);
camera.position.set(3, 2, 5);
let orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 5000);
let activeCam = camera;

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

// Environment (IBL) from RoomEnvironment — no external file needed
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTex;

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.autoRotateSpeed = 2.0;

/* ---------------- Lights ---------------- */
const hemi = new THREE.HemisphereLight(0xffffff, 0x335, 0.6);
scene.add(hemi);
const ambient = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambient);
const dir = new THREE.DirectionalLight(0xffffff, 2.5);
dir.position.set(6, 12, 8);
dir.castShadow = true;
dir.shadow.mapSize.set(2048, 2048);
dir.shadow.camera.near = 0.1; dir.shadow.camera.far = 60;
dir.shadow.camera.left = -15; dir.shadow.camera.right = 15;
dir.shadow.camera.top = 15; dir.shadow.camera.bottom = -15;
dir.shadow.bias = -0.0004;
scene.add(dir);

/* ---------------- Helpers ---------------- */
const grid = new THREE.GridHelper(20, 40, 0x444466, 0x222233);
scene.add(grid);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.ShadowMaterial({ opacity: 0.25 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
ground.visible = true;
scene.add(ground);

/* ---------------- State ---------------- */
let currentModel = null;
let originalClone = null;
let materials = [];
let mixer = null, clips = [], action = null;
const clock = new THREE.Clock();

/* ---------------- Loaders ---------------- */
const draco = new DRACOLoader();
draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
const ktx2 = new KTX2Loader().setTranscoderPath('https://unpkg.com/three@0.161.0/examples/jsm/libs/basis/').detectSupport(renderer);
const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(draco);
gltfLoader.setKTX2Loader(ktx2);

/* ---------------- Resize ---------------- */
function resize() {
  const w = viewport.clientWidth, h = viewport.clientHeight;
  if (w === 0 || h === 0) return;
  renderer.setSize(w, h, true);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const f = 3;
  orthoCam.left = -f * w / h; orthoCam.right = f * w / h;
  orthoCam.top = f; orthoCam.bottom = -f; orthoCam.updateProjectionMatrix();
}
window.addEventListener('resize', resize); resize();

/* ---------------- Render loop + FPS ---------------- */
let frames = 0, lastFps = performance.now();
function animate() {
  requestAnimationFrame(animate);
  const dt = clock.getDelta();
  if (mixer) mixer.update(dt);
  controls.update();
  renderer.render(scene, activeCam);
  frames++;
  const now = performance.now();
  if (now - lastFps >= 1000) {
    document.getElementById('fps').textContent = frames;
    frames = 0; lastFps = now;
  }
}
animate();

/* ---------------- Sidebar collapse logic ---------------- */
const leftBar = document.getElementById('left');
const rightBar = document.getElementById('right');
const openLeftTab = document.getElementById('openLeft');
const openRightTab = document.getElementById('openRight');
const btnLeft = document.getElementById('toggleLeft');
const btnRight = document.getElementById('toggleRight');

function syncSidebarUI() {
  const lc = leftBar.classList.contains('collapsed');
  const rc = rightBar.classList.contains('collapsed');
  openLeftTab.classList.toggle('hidden', !lc);
  openRightTab.classList.toggle('hidden', !rc);
  btnLeft.classList.toggle('active', !lc);
  btnRight.classList.toggle('active', !rc);
  // Resize the renderer after the CSS transition completes
  setTimeout(resize, 280);
}
function toggleSide(which) {
  (which === 'left' ? leftBar : rightBar).classList.toggle('collapsed');
  syncSidebarUI();
}
btnLeft.addEventListener('click', () => toggleSide('left'));
btnRight.addEventListener('click', () => toggleSide('right'));
openLeftTab.addEventListener('click', () => toggleSide('left'));
openRightTab.addEventListener('click', () => toggleSide('right'));

// keep renderer crisp during the transition
leftBar.addEventListener('transitionend', resize);
rightBar.addEventListener('transitionend', resize);

// Auto-collapse on small screens
function autoCollapse() {
  if (window.innerWidth < 820) {
    leftBar.classList.add('collapsed');
    rightBar.classList.add('collapsed');
  } else {
    leftBar.classList.remove('collapsed');
    rightBar.classList.remove('collapsed');
  }
  syncSidebarUI();
}
window.addEventListener('resize', () => { /* debounce-ish */ clearTimeout(window.__ac); window.__ac = setTimeout(autoCollapse, 150); });
autoCollapse(); // initial

/* ---------------- Toast ---------------- */
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2200);
}

/* ---------------- Load GLB ---------------- */
function showProgress(p) {
  const w = document.getElementById('progressWrap');
  w.classList.remove('hidden');
  document.getElementById('progressBar').style.width = p + '%';
  document.getElementById('progressTxt').textContent = p + '%';
  if (p >= 100) setTimeout(() => w.classList.add('hidden'), 400);
}

function loadGLB(arrayBuffer) {
  showProgress(20);
  gltfLoader.parse(arrayBuffer, '', (gltf) => {
    if (currentModel) { scene.remove(currentModel); disposeModel(currentModel); }
    currentModel = gltf.scene;
    currentModel.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
    scene.add(currentModel);
    originalClone = currentModel.clone(true);

    clips = gltf.animations || [];
    mixer = clips.length ? new THREE.AnimationMixer(currentModel) : null;
    buildAnimList();

    fitView(currentModel);
    collectMaterials();
    buildTree();
    updateStats();
    showProgress(100);
    document.getElementById('dropHint').classList.add('hidden');
    toast('Model loaded ✔');
  }, (err) => { console.error(err); showProgress(100); toast('❌ Failed to load file'); });
}

function disposeModel(obj) {
  obj.traverse((c) => {
    if (c.isMesh) {
      c.geometry?.dispose();
      const m = Array.isArray(c.material) ? c.material : [c.material];
      m.forEach(mat => mat?.dispose());
    }
  });
}

function fitView(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const dist = maxDim / (2 * Math.tan(Math.PI * camera.fov / 360));
  camera.position.copy(center).add(new THREE.Vector3(dist, dist * 0.6, dist * 1.3));
  controls.target.copy(center);
  camera.near = maxDim / 100; camera.far = maxDim * 100; camera.updateProjectionMatrix();
  ground.position.y = box.min.y;
  controls.update();
}

/* ---------------- Materials ---------------- */
function collectMaterials() {
  materials = [];
  const list = document.getElementById('materialList');
  list.innerHTML = '';
  let i = 0;
  currentModel.traverse((c) => {
    if (c.isMesh) {
      const arr = Array.isArray(c.material) ? c.material : [c.material];
      arr.forEach((mat, mi) => {
        const name = mat.name || `Material_${i}`;
        materials.push({ mesh: c, material: mat, slot: Array.isArray(c.material) ? mi : -1, name });
        const o = document.createElement('option'); o.value = i; o.textContent = name; list.appendChild(o);
        i++;
      });
    }
  });
  if (materials.length) { list.value = 0; syncMatUI(); }
  document.getElementById('matCountStat').textContent = materials.length;
}
function selMat() { return materials[document.getElementById('materialList').value]; }
function syncMatUI() {
  const m = selMat(); if (!m) return; const mat = m.material;
  if (mat.color) document.getElementById('matColor').value = '#' + mat.color.getHexString();
  if (mat.emissive) document.getElementById('matEmissive').value = '#' + mat.emissive.getHexString();
  document.getElementById('matMetal').value = mat.metalness ?? 0;
  document.getElementById('matRough').value = mat.roughness ?? 1;
  document.getElementById('matOpacity').value = mat.opacity ?? 1;
  document.getElementById('matEmInt').value = mat.emissiveIntensity ?? 1;
  document.getElementById('matWire').checked = !!mat.wireframe;
  document.getElementById('matFlat').checked = !!mat.flatShading;
  document.getElementById('matDouble').checked = mat.side === THREE.DoubleSide;
}
document.getElementById('materialList').addEventListener('change', syncMatUI);

const bind = (id, fn) => document.getElementById(id).addEventListener('input', () => { const m = selMat(); if (m) { fn(m.material); m.material.needsUpdate = true; } });
bind('matColor', mat => mat.color && mat.color.set(document.getElementById('matColor').value));
bind('matEmissive', mat => mat.emissive && mat.emissive.set(document.getElementById('matEmissive').value));
bind('matMetal', mat => 'metalness' in mat && (mat.metalness = +document.getElementById('matMetal').value));
bind('matRough', mat => 'roughness' in mat && (mat.roughness = +document.getElementById('matRough').value));
bind('matEmInt', mat => 'emissiveIntensity' in mat && (mat.emissiveIntensity = +document.getElementById('matEmInt').value));
bind('matOpacity', mat => { const v = +document.getElementById('matOpacity').value; mat.opacity = v; mat.transparent = v < 1; });
document.getElementById('matWire').addEventListener('change', e => { const m = selMat(); if (m) m.material.wireframe = e.target.checked; });
document.getElementById('matFlat').addEventListener('change', e => { const m = selMat(); if (m) { m.material.flatShading = e.target.checked; m.material.needsUpdate = true; } });
document.getElementById('matDouble').addEventListener('change', e => { const m = selMat(); if (m) m.material.side = e.target.checked ? THREE.DoubleSide : THREE.FrontSide; });

document.getElementById('addMaterial').addEventListener('click', () => {
  const m = selMat(); if (!m) return toast('Select a material');
  const nm = new THREE.MeshStandardMaterial({ color: 0xff8844, metalness: 0.2, roughness: 0.5 });
  nm.name = 'New_' + Date.now().toString().slice(-4);
  applyMatToMesh(m, nm); collectMaterials(); toast('Material replaced');
});
document.getElementById('removeMaterial').addEventListener('click', () => {
  const m = selMat(); if (!m) return;
  const def = new THREE.MeshStandardMaterial({ color: 0x999999 }); def.name = 'Default';
  applyMatToMesh(m, def); collectMaterials(); toast('Material reset');
});
document.getElementById('randomMat').addEventListener('click', () => {
  const m = selMat(); if (!m || !m.material.color) return;
  m.material.color.setHSL(Math.random(), 0.6, 0.55); syncMatUI();
});
document.getElementById('applyAll').addEventListener('click', () => {
  const m = selMat(); if (!m) return;
  const src = m.material;
  materials.forEach(o => { if (o.material.color && src.color) o.material.color.copy(src.color);
    if ('metalness' in o.material) o.material.metalness = src.metalness;
    if ('roughness' in o.material) o.material.roughness = src.roughness; });
  toast('Applied to all materials');
});
function applyMatToMesh(entry, newMat) {
  if (entry.slot >= 0 && Array.isArray(entry.mesh.material)) entry.mesh.material[entry.slot] = newMat;
  else entry.mesh.material = newMat;
}

// Texture replace
document.getElementById('texInput').addEventListener('change', e => {
  const file = e.target.files[0]; const m = selMat(); if (!file || !m) return;
  const url = URL.createObjectURL(file);
  new THREE.TextureLoader().load(url, tex => {
    tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false;
    m.material.map = tex; m.material.needsUpdate = true; toast('Texture applied');
  });
});

/* ---------------- View controls ---------------- */
document.getElementById('autoRotate').addEventListener('click', () => { controls.autoRotate = !controls.autoRotate; toast('Auto-rotate ' + (controls.autoRotate ? 'on' : 'off')); });
document.getElementById('resetView').addEventListener('click', () => currentModel && fitView(currentModel));
document.getElementById('toggleGrid').addEventListener('click', () => grid.visible = !grid.visible);
document.getElementById('toggleShadow').addEventListener('click', () => ground.visible = !ground.visible);
document.getElementById('rotSpeed').addEventListener('input', e => controls.autoRotateSpeed = +e.target.value);
document.getElementById('fov').addEventListener('input', e => { camera.fov = +e.target.value; camera.updateProjectionMatrix(); });
document.getElementById('bgColor').addEventListener('input', e => { if (!document.getElementById('useEnvBg').checked) scene.background = new THREE.Color(e.target.value); });
document.getElementById('lightInt').addEventListener('input', e => dir.intensity = +e.target.value);
document.getElementById('ambInt').addEventListener('input', e => ambient.intensity = +e.target.value);
document.getElementById('envInt').addEventListener('input', e => scene.environmentIntensity = +e.target.value);
document.getElementById('useEnvBg').addEventListener('change', e => { scene.background = e.target.checked ? envTex : new THREE.Color(document.getElementById('bgColor').value); });

document.getElementById('toggleOrtho').addEventListener('click', () => {
  activeCam = (activeCam === camera) ? orthoCam : camera;
  orthoCam.position.copy(camera.position);
  controls.object = activeCam; controls.update();
  toast(activeCam === camera ? 'Perspective' : 'Orthographic');
});

// View presets
document.getElementById('viewCube').addEventListener('click', e => {
  const v = e.target.dataset.v; if (!v || !currentModel) return;
  const box = new THREE.Box3().setFromObject(currentModel);
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length();
  const p = { front:[0,0,1], back:[0,0,-1], left:[-1,0,0], right:[1,0,0], top:[0,1,0.001], iso:[1,0.8,1] }[v];
  camera.position.set(c.x + p[0]*r, c.y + p[1]*r, c.z + p[2]*r);
  controls.target.copy(c); controls.update();
});

/* ---------------- Transform ---------------- */
document.getElementById('trScale').addEventListener('input', e => currentModel && currentModel.scale.setScalar(+e.target.value));
document.getElementById('trRotY').addEventListener('input', e => currentModel && (currentModel.rotation.y = THREE.MathUtils.degToRad(+e.target.value)));
document.getElementById('recenter').addEventListener('click', () => {
  if (!currentModel) return;
  const box = new THREE.Box3().setFromObject(currentModel);
  const c = box.getCenter(new THREE.Vector3());
  currentModel.position.sub(c); fitView(currentModel); toast('Centered');
});
document.getElementById('normalize').addEventListener('click', () => {
  if (!currentModel) return;
  const box = new THREE.Box3().setFromObject(currentModel);
  const s = box.getSize(new THREE.Vector3()); const max = Math.max(s.x, s.y, s.z) || 1;
  currentModel.scale.setScalar(2 / max); document.getElementById('trScale').value = 2 / max;
  fitView(currentModel); toast('Normalized size');
});

/* ---------------- Geometry ---------------- */
document.getElementById('retopo').addEventListener('click', () => {
  if (!currentModel) return toast('Load a model first');
  const strength = +document.getElementById('retopoStrength').value;
  const mod = new SimplifyModifier(); showProgress(30);
  setTimeout(() => {
    let done = 0;
    currentModel.traverse(c => {
      if (c.isMesh && c.geometry?.attributes?.position) {
        try {
          const remove = Math.floor(c.geometry.attributes.position.count * strength);
          const simplified = mod.modify(c.geometry, remove);
          if (simplified?.attributes?.position?.count > 0) { c.geometry.dispose(); c.geometry = simplified; done++; }
        } catch (err) { console.warn('skip mesh', err); }
      }
    });
    updateStats(); showProgress(100); toast(`Simplified ${done} mesh(es)`);
  }, 40);
});
document.getElementById('recalcNormals').addEventListener('click', () => {
  if (!currentModel) return;
  currentModel.traverse(c => c.isMesh && c.geometry && c.geometry.computeVertexNormals());
  toast('Normals recomputed');
});
document.getElementById('restoreModel').addEventListener('click', () => {
  if (!originalClone) return;
  scene.remove(currentModel); disposeModel(currentModel);
  currentModel = originalClone.clone(true);
  currentModel.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
  scene.add(currentModel); fitView(currentModel); collectMaterials(); buildTree(); updateStats();
  toast('Model restored');
});

/* ---------------- Animation ---------------- */
function buildAnimList() {
  const sel = document.getElementById('animList'); sel.innerHTML = '';
  const panel = document.getElementById('animPanel');
  if (!clips.length) { panel.style.opacity = .4; return; }
  panel.style.opacity = 1;
  clips.forEach((cl, i) => { const o = document.createElement('option'); o.value = i; o.textContent = cl.name || 'Clip ' + i; sel.appendChild(o); });
}
document.getElementById('animPlay').addEventListener('click', () => {
  if (!mixer || !clips.length) return toast('No animations');
  if (action) action.stop();
  action = mixer.clipAction(clips[+document.getElementById('animList').value]);
  action.reset().play(); toast('Playing');
});
document.getElementById('animStop').addEventListener('click', () => { if (action) action.stop(); });

/* ---------------- Scene Tree ---------------- */
function buildTree() {
  const tree = document.getElementById('tree'); tree.innerHTML = '';
  currentModel.traverse(obj => {
    if (obj === currentModel) return;
    if (obj.isMesh || obj.isGroup || obj.isObject3D) {
      const d = document.createElement('div');
      d.className = 'node'; d.textContent = (obj.isMesh ? '◆ ' : '▸ ') + (obj.name || obj.type);
      d.addEventListener('click', () => {
        document.querySelectorAll('.tree .node').forEach(n => n.classList.remove('sel'));
        d.classList.add('sel');
        const box = new THREE.Box3().setFromObject(obj);
        const c = box.getCenter(new THREE.Vector3());
        controls.target.copy(c); controls.update();
      });
      tree.appendChild(d);
    }
  });
}

/* ---------------- Stats ---------------- */
function updateStats() {
  let tris = 0, verts = 0, meshes = 0;
  currentModel.traverse(c => {
    if (c.isMesh && c.geometry) {
      meshes++; const g = c.geometry;
      verts += g.attributes.position.count;
      tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    }
  });
  document.getElementById('meshCount').textContent = meshes;
  document.getElementById('polyCount').textContent = Math.round(tris).toLocaleString();
  document.getElementById('vertCount').textContent = verts.toLocaleString();
}

/* ---------------- Export / Screenshot ---------------- */
document.getElementById('exportGlb').addEventListener('click', () => {
  if (!currentModel) return toast('Nothing to export');
  new GLTFExporter().parse(currentModel, res => {
    const blob = new Blob([res], { type: 'application/octet-stream' });
    download(blob, 'edited-model.glb');
  }, err => console.error(err), { binary: true });
});
document.getElementById('screenshot').addEventListener('click', () => {
  renderer.render(scene, activeCam);
  renderer.domElement.toBlob(b => download(b, 'screenshot.png'));
});
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

/* ---------------- Theme ---------------- */
document.getElementById('themeToggle').addEventListener('click', () => document.body.classList.toggle('light'));

/* ---------------- File input + drag/drop ---------------- */
document.getElementById('fileInput').addEventListener('change', e => { const f = e.target.files[0]; if (f) readFile(f); });
function readFile(file) {
  if (!/\.(glb|gltf)$/i.test(file.name)) return toast('Please select a .glb file');
  const r = new FileReader(); r.onload = ev => loadGLB(ev.target.result); r.readAsArrayBuffer(file);
}
viewport.addEventListener('dragover', e => { e.preventDefault(); viewport.classList.add('dragover'); });
viewport.addEventListener('dragleave', () => viewport.classList.remove('dragover'));
viewport.addEventListener('drop', e => { e.preventDefault(); viewport.classList.remove('dragover'); const f = e.dataTransfer.files[0]; if (f) readFile(f); });

/* ---------------- Keyboard shortcuts ---------------- */
window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  switch (e.key.toLowerCase()) {
    case '1': toggleSide('left'); break;
    case '2': toggleSide('right'); break;
    case 'r': document.getElementById('autoRotate').click(); break;
    case 'f': document.getElementById('resetView').click(); break;
    case 'g': document.getElementById('toggleGrid').click(); break;
    case 'w': { const m = selMat(); if (m) { m.material.wireframe = !m.material.wireframe; syncMatUI(); } break; }
    case 's': if (e.ctrlKey) { e.preventDefault(); document.getElementById('exportGlb').click(); } break;
  }
});

/* ---------------- Double-click focus ---------------- */
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
renderer.domElement.addEventListener('dblclick', e => {
  if (!currentModel) return;
  const r = renderer.domElement.getBoundingClientRect();
  mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  mouse.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  ray.setFromCamera(mouse, activeCam);
  const hits = ray.intersectObject(currentModel, true);
  if (hits.length) { controls.target.copy(hits[0].point); controls.update(); }
});