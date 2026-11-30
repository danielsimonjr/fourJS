import { BufferGeometry } from "@fourjs/geometry";
import { SpriteMaterial, StandardMaterial } from "@fourjs/materials";
import {
  CameraFacingSprite,
  Texture,
  Mesh,
  RenderTarget,
} from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as THREE from "three";

const size = 96;
function histogram(bytes: Uint8Array) {
  const counts = [0, 0, 0];
  for (let i = 0; i < bytes.length; i += 4)
    counts[bytes[i] > 128 ? 0 : bytes[i + 1] > 128 ? 1 : 2]++;
  return counts.map((n) => n / (size * size));
}

/** Compares stable fragment populations on two overlapping depth-writing layers. */
async function probe(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: size, height: size });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const scene = new Scene();
  scene.add(camera);
  const ref = new THREE.WebGLRenderer({ antialias: false }),
    rt = new THREE.WebGLRenderTarget(size, size),
    rc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10),
    rs = new THREE.Scene();
  rc.position.z = 2;
  function layer(z: number, red: boolean) {
    const positions = new Float32Array([
      -1,
      -1,
      z,
      1,
      -1,
      z,
      1,
      1,
      z,
      -1,
      1,
      z,
    ]);
    const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
    const geo = new BufferGeometry({ positions, indices });
    const material = new StandardMaterial({
      unlit: true,
      baseColor: red ? [1, 0, 0, 1] : [0, 1, 0, 1],
      alphaHash: true,
      opacity: 0.5,
    });
    const mesh = new Mesh(geo, material);
    scene.add(mesh);
    const rg = new THREE.BufferGeometry()
      .setAttribute("position", new THREE.BufferAttribute(positions, 3))
      .setIndex(new THREE.BufferAttribute(indices, 1));
    const rm = new THREE.MeshBasicMaterial({
      color: red ? 0xff0000 : 0x00ff00,
      opacity: 0.5,
      alphaHash: true,
    });
    const refMesh = new THREE.Mesh(rg, rm);
    rs.add(refMesh);
    return {
      mesh,
      material,
      rm,
      geo,
      dispose() {
        geo.dispose();
        material.dispose();
        rg.dispose();
        rm.dispose();
      },
    };
  }
  const far = layer(-0.32, false),
    front = layer(0.25, true);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const render = async () => {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    return new Uint8Array(await renderer.readPixels(target));
  };
  const reference = () => {
    ref.setRenderTarget(rt);
    ref.render(rs, rc);
    const bytes = new Uint8Array(size * size * 4);
    ref.readRenderTargetPixels(rt, 0, 0, size, size, bytes);
    return histogram(bytes);
  };
  try {
    const evidence = [];
    for (const opacity of [0, 0.25, 0.5, 1]) {
      front.material.opacity = front.rm.opacity = opacity;
      const bytes = await render(),
        repeat = await render();
      evidence.push({
        native: histogram(bytes),
        reference: reference(),
        stable: bytes.every((v, i) => v === repeat[i]),
      });
    }
    front.material.opacity = 0.5;
    front.material.unlit = false;
    front.material.setEmissive(1, 0, 0);
    front.material.vertexColors = true;
    front.geo.colors = new Float32Array([
      1, 1, 1, 0.5, 1, 1, 1, 0.5, 1, 1, 1, 0.5, 1, 1, 1, 0.5,
    ]);
    const shaded = await render();
    // Changing all world transforms together preserves the object-space hash.
    camera.position.x = 1;
    front.mesh.position.x = 1;
    far.mesh.position.x = 1;
    const moved = await render();
    const anchored = shaded.every((v, i) => v === moved[i]);
    front.material.alphaHash = false;
    front.material.opacity = 0;
    const disabled = histogram(await render());
    scene.remove(far.mesh);
    scene.remove(front.mesh);
    camera.position.x = 0;
    const texture = new Texture({
        width: 1,
        height: 1,
        data: Uint8Array.of(255, 255, 255, 128),
      }),
      spriteMaterial = new SpriteMaterial({ texture, alphaCutoff: 0.6 }),
      sprite = new CameraFacingSprite(spriteMaterial, { width: 2, height: 2 });
    scene.add(sprite);
    const count = (bytes: Uint8Array) =>
      bytes.filter((v, i) => i % 4 === 0 && v > 0).length / (size * size);
    let sprites;
    try {
      const cut = count(await render());
      spriteMaterial.alphaCutoff = 0.5;
      const full = count(await render());
      spriteMaterial.alphaHash = true;
      const hash = await render(),
        repeat = await render();
      spriteMaterial.opacity = 0.5;
      const multiplied = count(await render());
      spriteMaterial.alphaCutoff = null;
      const quarter = count(await render());
      sprites = {
        cut,
        full,
        half: count(hash),
        stable: hash.every((v, i) => v === repeat[i]),
        multiplied,
        quarter,
      };
    } finally {
      sprite.dispose();
      spriteMaterial.dispose();
      texture.dispose();
    }
    return {
      sprites,
      evidence,
      shaded: histogram(shaded),
      anchored,
      disabled,
    };
  } finally {
    far.dispose();
    front.dispose();
    target.dispose();
    renderer.dispose();
    rt.dispose();
    ref.dispose();
  }
}

declare global {
  interface Window {
    alphaHashProbe: typeof probe;
  }
}
window.alphaHashProbe = probe;
document.body.dataset["alphaHash"] = "ready";
