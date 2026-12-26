import { boxGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Renderable,
  buildInterpolatedRenderList,
  buildRenderList,
} from "@fourjs/render";
import {
  Group,
  type Node,
  PoseBuffer,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import {
  encodeSceneDocument,
  decodeSceneDocument,
  encodeFourBinaryPackage,
  decodeFourBinaryPackage,
  serializeScene,
  instantiateScene,
} from "@fourjs/serialization";
import { registerSceneNodeTypes, resourceCatalog } from "fourJS";

/** Exercise the same supported boundary in Node, a browser window and a worker.
 * Every descendant contributes one unit to the deepest drawable's translation. */
export function sceneDepthProbe() {
  const geometry = boxGeometry();
  const material = new UnlitMaterial();
  const io = registerSceneNodeTypes({
    geometries: resourceCatalog([["box", geometry]]),
    materials: resourceCatalog([["flat", material]]),
  });
  const root = new Scene();
  let parent: Node = root;
  for (let depth = 2; depth <= 512; depth++) {
    const child =
      depth === 512 ? new Renderable(geometry, material) : new Group();
    child.position.x = 1;
    parent.add(child);
    parent = child;
  }
  function collect(scene: Node) {
    const levels = resolveWorldTransforms(scene).visited;
    const direct = buildRenderList(scene, []).map(
      (item) => item.worldMatrix.elements[12],
    );
    const interpolated = buildInterpolatedRenderList(
      scene,
      new PoseBuffer(),
      0.5,
      [],
    ).map((item) => item.worldMatrix.elements[12]);
    return { levels, direct, interpolated };
  }
  const original = collect(root);
  const document = serializeScene(root, io.components, io.write);
  const text = decodeSceneDocument(encodeSceneDocument(document));
  const binary = decodeFourBinaryPackage(
    encodeFourBinaryPackage({ document }),
  ).document;
  return {
    original,
    text: collect(instantiateScene(text, io.components, io.read)),
    binary: collect(instantiateScene(binary, io.components, io.read)),
  };
}
