import { NodeMaterialBuilder } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-expression-frames.json" with { type: "json" };

/** Compare the actual owner's draw with the r187 Viewer's draw of the same expressions. */
export async function expressionFrames(view, renderer, readPreview, useGpu) {
  const r187 = recordedPage(recording).inOrder(useGpu ? "webgpu" : "webgl");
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
  const names = r187("names");
  const result = [];
  try {
    view.addExpression(names[0], owner, sample.nodeId);
    view.addExpression(names[1], owner, sample.nodeId, (v) =>
      v.swizzle("yxz").multiply(0.5),
    );
    for (const name of names) {
      await view.select(name);
      for (const [r, g] of [
        [0.5, 0.25],
        [0.75, 0.5],
      ]) {
        owner.setUniform("redGain", r).setUniform("greenGain", g);
        await view.refresh();
        const expected = r187(name);
        renderer.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          surface,
        );
        const ownerExpected = r187(`${name} owner`);
        result.push({
          name,
          actual: readPreview(),
          expected,
          owner: Array.from(new Uint8Array(await renderer.readPixels(surface))),
          ownerExpected,
        });
      }
    }
  } finally {
    view.remove("Signal / Raw");
    view.remove("Signal / Mapped");
    await view.refresh();
    mesh.dispose();
    geometry.dispose();
    owner.dispose();
    surface.dispose();
  }
  return result;
}
