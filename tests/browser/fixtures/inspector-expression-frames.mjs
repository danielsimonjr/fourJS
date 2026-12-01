import { NodeMaterialBuilder } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { inspect, label, setName, uniform, uv, vec3, vec4 } from "three/tsl";
import { RendererInspector } from "three/addons/inspector/RendererInspector.js";

/** Compare the actual owner's draw and the independently transformed r187 Viewer draw. */
export async function expressionFrames(
  view,
  renderer,
  readPreview,
  three,
  viewer,
  target,
) {
  const b = new NodeMaterialBuilder();
  const sample = b.vec3(
    b.uv().swizzle("x").multiply(b.uniform("redGain", "float")),
    b.uniform("greenGain", "float"),
    0.25,
  );
  b.output.color = b.vec4(sample.swizzle("zyx"), 1);
  const owner = b.build(),
    surface = new RenderTarget({ width: 16, height: 16, depth: false });
  const geometry = planeGeometry({ width: 2, height: 2 }),
    mesh = new Mesh(geometry, owner);
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 2;
  scene.add(mesh, camera);
  resolveWorldTransforms(scene);
  const red = uniform(0),
    green = uniform(0);
  const source = vec3(
    uv().x.mul(setName(red, "redGain")),
    label(green, "greenGain"),
    0.25,
  );
  const unchanged = inspect(source, "Signal / Raw");
  const mapped = new T.InspectorNode(source, "Signal / Mapped", (node) =>
    node.yxz.mul(0.5),
  );
  const registry = new RendererInspector().setRenderer(three);
  registry.begin();
  const frame = { renderer: { backend: three.backend, inspector: registry } };
  unchanged._inspectorNode.update(frame);
  mapped.update(frame);
  const [rawRef, mappedRef] = registry.currentNodes;
  registry.finish();
  const refMaterial = new T.NodeMaterial();
  refMaterial.fragmentNode = vec4(unchanged.zyx, 1);
  const refQuad = new T.QuadMesh(refMaterial);
  const result = [];
  three.setSize(16, 16);
  const outputColorSpace = three.outputColorSpace;
  try {
    view.addExpression(rawRef.getName(), owner, sample.nodeId);
    view.addExpression(mappedRef.getName(), owner, sample.nodeId, (v) =>
      v.swizzle("yxz").multiply(0.5),
    );
    for (const ref of [rawRef, mappedRef]) {
      const name = ref.getName();
      await view.select(name);
      // Capture the r187 Viewer's display transform, then draw its encoded result into a linear attachment.
      three.outputColorSpace = T.SRGBColorSpace;
      const data = viewer.getCanvasDataByNode(three, ref);
      data.canvasAspect.value = 1;
      three.outputColorSpace = T.LinearSRGBColorSpace;
      for (const [r, g] of [
        [0.5, 0.25],
        [0.75, 0.5],
      ]) {
        owner.setUniform("redGain", r).setUniform("greenGain", g);
        red.value = r;
        green.value = g;
        await view.refresh();
        three.setRenderTarget(target);
        data.quad.render(three);
        data.rttNode.updateBefore({ renderer: three });
        data.quad.render(three);
        const expected = Array.from(
          await three.readRenderTargetPixelsAsync(target, 0, 0, 16, 16),
        );
        renderer.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          surface,
        );
        refQuad.render(three);
        const ownerExpected = Array.from(
          await three.readRenderTargetPixelsAsync(target, 0, 0, 16, 16),
        );
        result.push({
          name,
          actual: readPreview(),
          expected,
          owner: Array.from(new Uint8Array(await renderer.readPixels(surface))),
          ownerExpected,
          unchanged: unchanged === source,
        });
      }
    }
  } finally {
    three.outputColorSpace = outputColorSpace;
    view.remove("Signal / Raw");
    view.remove("Signal / Mapped");
    await view.refresh();
    mesh.dispose();
    geometry.dispose();
    owner.dispose();
    surface.dispose();
    refMaterial.dispose();
    registry.dispose();
  }
  return result;
}
