import * as T from "three/webgpu";
import { attribute, vec3, uniform } from "three/tsl";
import { parseThreeObject, writeThreeObject } from "fourJS";
import { RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** r187 NodeLoader assigns Node.uuid, whose base prototype only supplies a getter. */
function readableNodeTypes(records) {
  const constructors = {};
  for (const { type } of records ?? []) {
    constructors[type] ??= class extends T[type] {
      get uuid() {
        return super.uuid;
      }
      set uuid(value) {
        this._uuid = value;
      }
    };
  }
  return constructors;
}

/** Compares imported normal and capture materials with r187 node renderers under camera roll. */
window.normalNodeProbe = async (gpu, matcap = false) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  await ref.init();
  const target = new RenderTarget({ width: 16, height: 16 }),
    rt = new T.RenderTarget(16, 16);
  ref.setRenderTarget(rt);
  ref.setClearColor(0, 1);
  const ortho = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    refOrtho = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  const perspective = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1,
    near: 0.1,
    far: 10,
  });
  const refPerspective = new T.PerspectiveCamera(60, 1, 0.1, 10);
  ortho.position.z =
    refOrtho.position.z =
    perspective.position.z =
    refPerspective.position.z =
      2;
  const g = new T.BufferGeometry().copy(new T.PlaneGeometry(2, 2));
  const source = new T.Scene(),
    m = matcap
      ? new T.MeshMatcapNodeMaterial({ side: T.DoubleSide })
      : new T.MeshNormalNodeMaterial({ side: T.DoubleSide }),
    mesh = new T.Mesh(g, m);
  source.add(mesh);
  const samples = [];
  const gain = uniform(0.25);
  const pixels = Uint8Array.of(170, 125, 80, 255);
  const capture = matcap ? new T.DataTexture(pixels, 1, 1) : null;
  const nativeCapture = matcap
    ? new Texture({ width: 1, height: 1, data: pixels })
    : null;
  if (capture) capture.needsUpdate = true;
  try {
    for (const [x, y, z, flat, roll, opacity, custom] of [
      [0, 0, 1, false, 0, 1],
      [-0.98, 0, 0.199, false, 0, 1],
      [0.6, 0.8, 0, false, 0.75, 1],
      [0.6, 0.8, 0, true, 0.75, 1],
      [0.6, 0.8, 0, false, 0.75, 0.5],
      [0, 0, 1, false, 0.55, 0.6, "both"],
      [0, 0, 1, false, -0.3, 0.35, "normal"],
      [0, 0, 1, true, 0.4, 0.65, "opacity"],
      [0, 0, 1, false, 0, 0.4, "opaque"],
      ...(matcap
        ? [
            [0, 0, 1, false, 0, 1, "moved"],
            [0, 0, 1, false, 0, 1, "visible"],
            [0, 0, 1, false, 0.7, 1, "positiveNormal"],
            [0, 0, 1, true, -0.6, 1, "negativeNormal"],
            [0, 0, 1, false, 0.45, 1, "perspectiveNormal"],
          ]
        : []),
    ]) {
      for (let i = 0; i < g.attributes.normal.count; i++)
        g.attributes.normal.setXYZ(i, x, y, z);
      g.attributes.normal.needsUpdate = true;
      m[matcap ? "colorNode" : "normalNode"] =
        custom === "both" || custom === "normal"
          ? (matcap ? vec3(0.8, 0.45, 0.2) : vec3(0.3, -0.6, 0.12)).mul(gain)
          : null;
      if (matcap) {
        m.normalNode =
          custom === "positiveNormal" ||
          custom === "negativeNormal" ||
          custom === "perspectiveNormal"
            ? vec3(0.3, custom === "positiveNormal" ? 0.5 : -0.5, 1).mul(gain)
            : null;
        m.positionNode =
          custom === "moved" || custom === "visible"
            ? attribute("position", "vec3")
                .mul(0.5)
                .add(vec3(gain, 0, 0))
            : null;
        m.displacementMap = m.positionNode ? capture : null;
        m.displacementScale = 30;
        m.matcap = custom === "normal" || custom === "opacity" ? capture : null;
        m.map = m.alphaMap = custom === "both" ? capture : null;
      }
      m.opacityNode =
        custom === "both" || custom === "opacity" ? gain.mul(0.8) : null;
      gain.value = 0.25;
      m.flatShading = flat;
      m.transparent = opacity < 1 && custom !== "opaque";
      m.opacity = opacity;
      m.needsUpdate = true;
      const isPerspective = custom === "perspectiveNormal";
      const c = isPerspective ? perspective : ortho,
        rc = isPerspective ? refPerspective : refOrtho;
      c.rotation.set(0, 0, Math.sin(roll / 2), Math.cos(roll / 2));
      rc.rotation.z = roll;
      resolveWorldTransforms(c);
      const asset = parseThreeObject(source.toJSON(), {
        resolveTexture: (uuid) =>
          uuid === capture?.uuid ? nativeCapture : undefined,
      });
      try {
        if (custom && custom !== "opaque") {
          const loaded = asset.materials.get(m.uuid);
          gain.value = custom === "visible" ? 0.1 : 0.75;
          loaded.material.setUniform(
            loaded.nodeUniforms.get(gain.uuid),
            gain.value,
          );
        }
        resolveWorldTransforms(asset.root);
        renderer.render(
          asset.root,
          [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        ref.render(source, rc);
        const px = isPerspective ? 12 : 8;
        const wanted = await ref.readRenderTargetPixelsAsync(
          rt,
          px,
          gpu ? 7 : 8,
          1,
          1,
        );
        let roundtrip;
        if (matcap) {
          const exported = writeThreeObject(asset.root);
          const restored = new T.NodeObjectLoader()
            .setNodes(readableNodeTypes(exported.nodes))
            .setNodeMaterials(T)
            .parse(exported);
          const mesh = restored.children[0];
          try {
            if (!mesh.material.isMeshMatcapNodeMaterial)
              throw new Error("Missing exported matcap material");
            ref.render(restored, rc);
            roundtrip = await ref.readRenderTargetPixelsAsync(
              rt,
              px,
              gpu ? 7 : 8,
              1,
              1,
            );
          } finally {
            mesh.geometry.dispose();
            const textures = new Set(
              Object.values(mesh.material).filter((value) => value?.isTexture),
            );
            for (const texture of textures) texture.dispose();
            mesh.material.dispose();
          }
        }
        const native = new Uint8Array(await renderer.readPixels(target));
        samples.push([
          Array.from(native.slice(4 * (8 * 16 + px), 4 * (8 * 16 + px + 1))),
          Array.from(wanted.slice(0, 4)),
          ...(roundtrip ? [Array.from(roundtrip.slice(0, 4))] : []),
        ]);
      } finally {
        asset.dispose();
      }
    }
    return samples;
  } finally {
    capture?.dispose();
    nativeCapture?.dispose();
    g.dispose();
    m.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    ref.dispose();
  }
};
document.body.dataset.normalNode = "ready";
