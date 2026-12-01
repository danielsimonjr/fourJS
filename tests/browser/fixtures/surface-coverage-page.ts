import {
  orderedLocalColor,
  referenceLocalColor,
} from "./ordered-shader-locals.mjs";
import {
  subBuildColor,
  referenceSubBuildColor,
  scopedColor,
  referenceScopedColor,
} from "./shader-fragment-colors.mjs";
import {
  signatureColor,
  referenceSignatureColor,
} from "./shader-signature-color.mjs";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { Discard, Fn, uniform, uv, vec4 } from "three/tsl";

async function probe(
  gpu: boolean,
  flow?: "functions" | "constructors" | "scopes" | "sub-builds" | "signature",
) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await reference.init();
  const geometry = planeGeometry({ width: 2, height: 2 });
  const front = new NodeMaterialBuilder(),
    back = new NodeMaterialBuilder();
  if (flow === "sub-builds") front.output.color = subBuildColor(front);
  else if (flow === "signature") front.output.color = signatureColor(front);
  else if (flow === "scopes") front.output.color = scopedColor(front);
  else if (flow) front.output.color = orderedLocalColor(front);
  else {
    front.output.coverage = front
      .uv()
      .swizzle("x")
      .compare(">=", front.uniform("cutoff", "float"));
    front.output.color = front.vec4(1, 0, 0, 1);
  }
  back.output.color = back.vec4(0, 0, 1, 1);
  const a = front.build(),
    b = back.build({ transparent: true });
  const scene = new Scene(),
    far = new Mesh(geometry, b);
  far.position.z = -1;
  scene.add(new Mesh(geometry, a), far);
  resolveWorldTransforms(scene);
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  c.position.z = 2;
  const target = new RenderTarget({ width: 4, height: 1 });
  const view = createFullscreenViewport(c);
  const rg = new T.PlaneGeometry(2, 2),
    ra = new T.MeshBasicNodeMaterial(),
    rb = new T.MeshBasicNodeMaterial({ transparent: true });
  const cutoff = uniform(0);
  const signature =
    flow === "signature" ? referenceSignatureColor(cutoff, gpu) : undefined;
  ra.fragmentNode = signature
    ? signature.color
    : flow === "sub-builds"
      ? referenceSubBuildColor(cutoff)
      : flow === "scopes"
        ? referenceScopedColor(cutoff)
        : flow
          ? referenceLocalColor(cutoff, flow === "constructors")
          : Fn(() => {
              Discard(uv().x.lessThan(cutoff));
              return vec4(1, 0, 0, 1);
            })();
  rb.fragmentNode = vec4(0, 0, 1, 1);
  const rs = new T.Scene(),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  const rf = new T.Mesh(rg, rb);
  rf.position.z = -1;
  rs.add(new T.Mesh(rg, ra), rf);
  const rt = new T.RenderTarget(4, 1);
  rt.texture.colorSpace = T.NoColorSpace;
  const frames = [];
  try {
    for (const value of [0, 0.5, 1]) {
      if (signature) signature.update(value);
      else cutoff.value = value;
      a.setUniform("cutoff", value);
      native.render(scene, [view], undefined, target);
      reference.setRenderTarget(rt);
      reference.render(rs, rc);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(target))],
        expected: Array.from(
          await reference.readRenderTargetPixelsAsync(rt, 0, 0, 4, 1),
        ),
      });
    }
    return frames;
  } finally {
    a.dispose();
    b.dispose();
    geometry.dispose();
    target.dispose();
    native.dispose();
    ra.dispose();
    rb.dispose();
    rg.dispose();
    rt.dispose();
    await reference.dispose();
  }
}
declare global {
  interface Window {
    surfaceCoverageProbe: typeof probe;
  }
}
window.surfaceCoverageProbe = probe;
document.body.dataset.surfaceCoverage = "ready";
