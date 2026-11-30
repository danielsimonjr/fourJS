import * as THREE from "three";
import { SMAAPass as ReferencePass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { RenderTarget, Texture, SmaaPass } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerEffectPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";

function image(width: number, height: number) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = 4 * (y * width + x),
        lit =
          y < 0.48 * x + 1 ||
          (x > 6 && x < 13 && y > 12 && y < 22) ||
          (x > 28 && y > 19 && (x + y) % 2 === 0);
      data.set(lit ? [249, 38, 89, 221] : [23, 151, 202, 61], p);
    }
  return data;
}
async function reference(data: Uint8Array, width: number, height: number) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
  renderer.setSize(width, height, false);
  renderer.setClearColor(0, 0);
  const source = new THREE.WebGLRenderTarget(width, height),
    target = source.clone();
  const texture = new THREE.DataTexture(new Uint8Array(data), width, height);
  texture.needsUpdate = true;
  const scene = new THREE.Scene(),
    camera = new THREE.Camera(),
    geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { map: { value: texture as THREE.Texture } },
    vertexShader:
      "varying vec2 coord; void main(){coord=uv;gl_Position=vec4(position,1.0);}",
    fragmentShader:
      "uniform sampler2D map; varying vec2 coord; void main(){gl_FragColor=texture2D(map,coord);}",
    depthTest: false,
    depthWrite: false,
  });
  scene.add(new THREE.Mesh(geometry, material));
  const pass = new ReferencePass() as ReferencePass & {
    _areaTexture: THREE.Texture<HTMLImageElement>;
    _searchTexture: THREE.Texture<HTMLImageElement>;
    _edgesRT: THREE.WebGLRenderTarget;
    _weightsRT: THREE.WebGLRenderTarget;
  };
  try {
    await Promise.all([
      pass._areaTexture.image.decode(),
      pass._searchTexture.image.decode(),
    ]);
    // decode() can resolve before the upstream load-event callback marks the textures dirty.
    pass._areaTexture.needsUpdate = true;
    pass._searchTexture.needsUpdate = true;
    pass.setSize(width, height);
    renderer.setRenderTarget(source);
    renderer.render(scene, camera);
    pass.render(renderer, target, source, 0, false);
    const read = () => {
      const bytes = new Uint8Array(data.length);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, bytes);
      return bytes;
    };
    const color = read();
    const copy = (tex: THREE.Texture) => {
      material.uniforms.map.value = tex;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      return read();
    };
    return [copy(pass._edgesRT.texture), copy(pass._weightsRT.texture), color];
  } finally {
    pass.dispose();
    source.dispose();
    target.dispose();
    geometry.dispose();
    material.dispose();
    texture.dispose();
    renderer.dispose();
  }
}
async function probe(
  backend: "webgl" | "webgpu",
  width: number,
  height: number,
) {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const data = image(width, height),
    expected = await reference(data, width, height);
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  r.resize(width, height);
  const make = (format: "rgba8" | "rgba16float" = "rgba8") =>
    new RenderTarget({ width, height, format, depth: false });
  const source = make(),
    edges = make("rgba16float"),
    weights = make("rgba16float"),
    target = make(),
    pass = new SmaaPass();
  const texture = new Texture({
    width,
    height,
    data,
    role: "data",
    filter: "nearest",
  });
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.sampler("image");
  try {
    r.renderEffect({
      kind: "effect",
      source: target.colorTexture,
      target: source,
      effect: { kind: "graph", graph: b.graph(), textures: { image: texture } },
    });
    for (const p of pass.createPasses({ source, edges, weights, target }))
      r.renderEffect(p);
    const read = async () => new Uint8Array(await r.readPixels(target));
    const color = await read();
    const copy = async (t: RenderTarget) => {
      r.renderEffect({
        kind: "effect",
        source: t.colorTexture,
        target,
        effect: { kind: "copy" },
      });
      return read();
    };
    const results = [await copy(edges), await copy(weights), color];
    return results.map((result, i) => {
      const wanted = expected[i];

      let maxError = 0,
        changed = 0,
        nonzero = 0,
        worst = 0;
      for (let j = 0; j < result.length; j++) {
        const error = Math.abs(result[j] - wanted[j]);
        if (error > maxError) {
          maxError = error;
          worst = j;
        }
        if (error > 1) changed++;
        if (wanted[j] !== 0) nonzero++;
      }
      return {
        maxError,
        changed,
        nonzero,
        worst,
        actual: result[worst],
        expected: wanted[worst],
        smoothed:
          i === 2
            ? result.filter((v, j) => j % 4 === 0 && v !== 249 && v !== 23)
                .length
            : 0,
      };
    });
  } finally {
    for (const t of [source, edges, weights, target]) t.dispose();
    texture.dispose();
    pass.dispose();
    r.dispose();
  }
}
declare global {
  interface Window {
    smaaProbe: typeof probe;
  }
}
window.smaaProbe = probe;
document.body.dataset.smaa = "ready";
