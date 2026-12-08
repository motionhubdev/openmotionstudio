// The film skill's live 3D example (docs/tech/blender-and-live-3d.md, "Reusable agent workflow"): the model
// blender/scripts/scene.py exports, drawn by three.js from the film's time. The Studio copies it into a project as
// parts/blender-model.tsx (blender_example). Draw it in a layer the size of the frame, in a scene LOOP_SECONDS long,
// and run verify_film with loop: true.
import {useAsset, useTime, useVideoConfig} from '@motionhub/runtime';
import {useLayoutEffect, useRef} from 'react';
import * as THREE from 'three';
import {GLTFLoader, type GLTF} from 'three/addons/loaders/GLTFLoader.js';
import beat from './beat.json';
import model from './scene.glb';

/** The loop's length, from the beat grid Blender keyed the model on: its bars of beats at its tempo. */
export const LOOP_SECONDS = (beat.bars * beat.beatsPerBar * 60) / beat.bpm;

interface Drawn {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  mixer: THREE.AnimationMixer;
}

/** Frees what three.js gave the GPU for a model: its geometries, materials and their textures. */
function release(root: THREE.Object3D) {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    mesh.geometry?.dispose();
    for (const material of [mesh.material ?? []].flat()) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
      material.dispose();
    }
  });
}

export function BlenderModel() {
  const t = useTime();
  const {width, height} = useVideoConfig();
  // Loaded once however often the scene is drawn; a still, check, verify_film and an export wait for it.
  const gltf = useAsset<GLTF>('parts/scene.glb', () => new GLTFLoader().loadAsync(model));
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<Drawn | null>(null);

  useLayoutEffect(() => {
    if (!gltf || !canvas.current) return;
    // One renderer for this layer, lost with it: a page keeps at most 16 WebGL contexts.
    const renderer = new THREE.WebGLRenderer({canvas: canvas.current, antialias: true, preserveDrawingBuffer: true});
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0d0f14');
    scene.add(new THREE.HemisphereLight('#dfe8ff', '#20140c', 1.2));
    const key = new THREE.DirectionalLight('#ffffff', 2.5);
    key.position.set(3, 5, 3);
    scene.add(key);
    scene.add(gltf.scene);
    // Blender's camera, so the live film frames the model as the style frame did.
    const found = gltf.cameras[0];
    const camera = found ?? new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    if (!found) camera.position.set(0, 2.4, 7.5);
    const mixer = new THREE.AnimationMixer(gltf.scene);
    for (const clip of gltf.animations) mixer.clipAction(clip).play();
    drawn.current = {renderer, scene, camera, mixer};
    return () => {
      drawn.current = null;
      mixer.stopAllAction();
      mixer.uncacheRoot(gltf.scene);
      scene.remove(gltf.scene);
      release(gltf.scene);
      renderer.dispose();
      renderer.forceContextLoss();
    };
  }, [gltf, width, height]);

  // Every frame from the film's time alone, wrapped on the loop: the frame at LOOP_SECONDS is the frame at 0.
  useLayoutEffect(() => {
    const now = drawn.current;
    if (!now) return;
    now.mixer.setTime(t % LOOP_SECONDS);
    now.renderer.render(now.scene, now.camera);
  });

  // Until the model has loaded, a grey outline that is plainly not the model.
  if (!gltf) return <div style={{position: 'absolute', inset: '30%', border: '4px dashed #5b6270', borderRadius: 24}} />;
  return <canvas ref={canvas} width={width} height={height} style={{position: 'absolute', inset: 0, width: '100%', height: '100%'}} />;
}
