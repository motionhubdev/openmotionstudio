// The Studio's model viewer: one GLB of the project, drawn with three.js on the oms-preview: scheme in a sandboxed frame,
// as a film is, since a model may be an agent's output (ADR 0004). It loads `project/<file>` (?file=, a path in the
// project) through the runtime's createAssets, so its readiness and its failure are said as a film's asset's are, over
// the preview bridge (src/shared/preview.ts): oms:loading names it while it loads, oms:error says why it did not load
// ("parts/robot.glb did not load: …"), and oms:model gives its size and counts once it has. It turns on a turntable
// until the person takes it with the pointer (orbit, zoom, pan).
//
// Built by scripts/build-preview.mjs into resources/preview/model.js; the page is serve.ts's MODEL_PAGE.

import { createAssets } from '@motionhub/runtime';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { FromPreview } from '../shared/preview';

const post = (message: FromPreview) => parent.postMessage(message, '*');

addEventListener('error', (event) => post({ type: 'oms:error', message: String(event.error?.message ?? event.message) }));
addEventListener('unhandledrejection', (event) => post({ type: 'oms:error', message: String(event.reason?.message ?? event.reason) }));

/** What GLTFLoader gives: the model's scene graph and its animation clips. */
interface Gltf {
  scene: { traverse(visit: (object: { isMesh?: boolean; material?: unknown }) => void): void };
  animations: unknown[];
}

/** The model's size along x, y and z, and how many meshes, materials and animations it holds. */
function describe(gltf: Gltf): Extract<FromPreview, { type: 'oms:model' }> {
  const meshes = new Set<unknown>();
  const materials = new Set<unknown>();
  gltf.scene.traverse((object) => {
    if (!object.isMesh) return;
    meshes.add(object);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) if (material) materials.add(material);
  });
  const size = new THREE.Box3().setFromObject(gltf.scene).getSize(new THREE.Vector3());
  return { type: 'oms:model', size: [size.x, size.y, size.z], meshes: meshes.size, materials: materials.size, animations: gltf.animations.length };
}

function show(file: string): void {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(devicePixelRatio);
  document.body.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.autoRotate = true;
  controls.enableDamping = true;
  // the turntable stops once the person turns it themselves
  controls.addEventListener('start', () => (controls.autoRotate = false));
  const fit = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / Math.max(1, innerHeight);
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', fit);
  fit();
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });

  const assets = createAssets();
  const url = `project/${file.split('/').map(encodeURIComponent).join('/')}`;
  const said = () => {
    const state = assets.state(file, () => new GLTFLoader().loadAsync(url));
    post({ type: 'oms:loading', labels: assets.pending() });
    if (state.status === 'loading') return;
    stop();
    if (state.status === 'failed') return post({ type: 'oms:error', message: state.error!.message });
    const gltf = state.value as Gltf;
    scene.add(gltf.scene);
    // framed whole, from a little above, the controls turning about its middle
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const middle = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-3);
    const distance = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.updateProjectionMatrix();
    camera.position.copy(middle).add(new THREE.Vector3(1, 0.6, 1).normalize().multiplyScalar(distance));
    controls.target.copy(middle);
    post(describe(gltf));
  };
  const stop = assets.subscribe(said);
  said();
}

const file = new URLSearchParams(location.search).get('file');
if (file) show(file);
else post({ type: 'oms:error', message: 'The model viewer was given no file.' });
