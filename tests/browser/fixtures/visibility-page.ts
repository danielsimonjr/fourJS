import {
  BufferGeometry,
  buildMeshletLODs,
  planeGeometry,
} from "@fourjs/geometry";
import { LitMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  DirectionalLight,
  PointLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebgpuVisibilityPass, WebgpuMeshletDraw } from "fourJS";

/** Compares the two-pass resolve with normal hardware interpolation, then shades the same winners by primitive ID. */
export async function probeVisibilityMaterials(reversedDepthBuffer = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 65;
  canvas.height = 49;
  const renderer = new WebgpuRenderer();
  await renderer.initialize({ canvas, reversedDepthBuffer });
  renderer.resize(65, 49);
  const target = new RenderTarget({ width: 65, height: 49 }),
    camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 65 / 49,
      near: 0.25,
      far: 20,
    });
  camera.position.set(0, 0, 3);
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const scene = new Scene(),
    pass = new WebgpuVisibilityPass(renderer);
  const tex = new Texture({
    width: 2,
    height: 2,
    data: Uint8Array.of(
      255,
      255,
      255,
      255,
      255,
      180,
      255,
      255,
      80,
      255,
      255,
      255,
      255,
      255,
      110,
      255,
    ),
    filter: "linear",
    role: "data",
  });
  const g = new BufferGeometry({
    positions: Float32Array.of(
      -2,
      -1.2,
      0,
      2,
      -1.2,
      -1,
      2,
      1.2,
      -1,
      -2,
      1.2,
      0,
    ),
    uvs: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1),
    colors: Float32Array.of(1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 0, 1),
    normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1),
    indices: Uint16Array.of(0, 1, 2, 0, 2, 3),
  });
  const m = new UnlitMaterial({ map: tex, vertexColors: true }),
    background = new Mesh(g, m);
  const frontGeometry = planeGeometry({ width: 0.65, height: 0.65 }),
    frontMaterial = new UnlitMaterial({ color: [0, 0, 1, 1] });
  const data = buildMeshletLODs(frontGeometry, {
      ratios: [1],
      maxTriangles: 1,
    }),
    front = new WebgpuMeshletDraw(renderer, data, frontMaterial);
  front.mesh.position.set(0.0, 0, 1);
  scene.add(background, front.mesh);
  const read = async () => new Uint8Array(await renderer.readPixels(target));
  try {
    front.update(camera, 49);
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const normal = await read();
    const items = [{ source: background }, { source: front }];
    pass.render(target, camera, items);
    const resolved = await read();
    const pixel = (f: Uint8Array, x: number, y: number) =>
      Array.from(f.slice(4 * (y * 65 + x), 4 * (y * 65 + x) + 3));
    let max = 0,
      nonblack = 0;
    for (let i = 0; i < normal.length; i++) {
      max = Math.max(max, Math.abs(normal[i] - resolved[i]));
      if (i % 4 !== 3 && normal[i] > 0) nonblack++;
    }
    const ids =
      "fn shade(s:Surface)->vec4f{return vec4f(f32(s.objectId-1u),f32(s.triangleId),s.normal.z,1);}";
    pass.render(
      target,
      camera,
      items.map((item) => ({ ...item, shade: ids })),
    );
    const debug = await read();
    const colors = new Set<string>();
    for (let i = 0; i < debug.length; i += 4)
      colors.add([...debug.subarray(i, i + 3)].join(","));
    const litMaterial = new LitMaterial({
        color: [0.65, 0.4, 0.25, 1],
        map: tex,
      }),
      litMesh = new Mesh(g, litMaterial);
    scene.remove(background, front.mesh);
    scene.add(litMesh);
    const sun = new DirectionalLight({ intensity: 0.65 }),
      bulb = new PointLight({ intensity: 0.7 });
    sun.position.set(0, 0, 2);
    bulb.position.set(1, 1, 1);
    scene.add(sun, bulb);
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const referenceLit = await read();
    pass.render(target, camera, [{ source: litMesh }]);
    const actualLit = await read();
    let litMax = 0,
      litEnergy = 0;
    for (let i = 0; i < actualLit.length; i++) {
      litMax = Math.max(litMax, Math.abs(actualLit[i] - referenceLit[i]));
      if (i % 4 !== 3) litEnergy += actualLit[i];
    }
    const clipped = new BufferGeometry({
      positions: Float32Array.of(
        -0.05,
        0.1,
        2.96,
        -0.9,
        -0.7,
        1.5,
        0.9,
        -0.7,
        1,
      ),
      colors: Float32Array.of(1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1),
    });
    const clippedMaterial = new UnlitMaterial({ vertexColors: true }),
      clippedMesh = new Mesh(clipped, clippedMaterial);
    scene.remove(litMesh);
    scene.add(clippedMesh);
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const clipReference = await read();
    pass.render(target, camera, [{ source: clippedMesh }]);
    const clipResult = await read();
    let clipMax = 0,
      clipEnergy = 0;
    for (let i = 0; i < clipResult.length; i++) {
      clipMax = Math.max(clipMax, Math.abs(clipResult[i] - clipReference[i]));
      if (i % 4 !== 3) clipEnergy += clipResult[i];
    }
    clipped.dispose();
    clippedMaterial.dispose();
    litMaterial.dispose();
    return {
      max,
      litMax,
      litEnergy,
      clipMax,
      clipEnergy,
      nonblack,
      front: pixel(resolved, 32, 24),
      corners: [pixel(resolved, 0, 0), pixel(debug, 0, 0)],
      winners: [...colors].sort(),
    };
  } finally {
    pass.dispose();
    front.dispose();
    data.geometry.dispose();
    frontGeometry.dispose();
    g.dispose();
    m.dispose();
    frontMaterial.dispose();
    tex.dispose();
    target.dispose();
    renderer.dispose();
  }
}
