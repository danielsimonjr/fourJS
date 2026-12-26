import { boxGeometry } from "@fourjs/geometry";
import {
  buildPropagationPath,
  dispatchKeyEvent,
  SceneKeyEvent,
} from "@fourjs/input";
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
import {
  Panel,
  RadioButton,
  checkedRadio,
  collectPickables,
  installAccessibilityMirror,
  installKeyboardTraversal,
  keyboardFocusTarget,
  type DocumentLike,
} from "@fourjs/ui";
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

/** Walk 511 panels to a radio at level 512. Workers have no DOM mirror. */
export function uiDepthProbe(host?: DocumentLike) {
  const root = new Panel({ interactive: false });
  const first = new RadioButton({
    group: "quality",
    checked: true,
    width: 8,
    height: 4,
    accessibility: { role: "radio", label: "Low" },
  });
  root.add(first);
  let parent = root;
  for (let depth = 2; depth < 512; depth++) {
    const panel = new Panel({ interactive: false });
    parent.add(panel);
    parent = panel;
  }
  const last = new RadioButton({
    group: "quality",
    width: 32,
    height: 16,
    accessibility: { role: "radio", label: "High" },
  });
  parent.add(last);
  root.layout();
  const hits = collectPickables(root);
  const focus = keyboardFocusTarget(root);
  const press = (key: string) => {
    const target = focus()!;
    dispatchKeyEvent(
      new SceneKeyEvent({ type: "keydown", key, code: key, target }),
      buildPropagationPath(target),
    );
  };
  const mirror =
    host || typeof document !== "undefined"
      ? installAccessibilityMirror(root, { document: host })
      : null;
  const stop = installKeyboardTraversal(root);
  try {
    const initial = mirror?.elementFor(last)?.checked;
    press("Tab");
    const tabbed = focus() === first;
    press("ArrowRight");
    return {
      levels: buildPropagationPath(last).length,
      size: [root.measuredWidth, root.measuredHeight],
      pickable:
        hits.length === 2 &&
        hits[0] === first.hitArea &&
        hits[1] === last.hitArea,
      focused: tabbed && focus() === last,
      selected: !first.checked && checkedRadio(root, "quality") === last,
      mirrored: mirror
        ? [
            initial,
            mirror.elementFor(last)?.checked,
            mirror.elementFor(first)?.checked,
          ]
        : null,
    };
  } finally {
    stop();
    mirror?.dispose();
    last.blur();
  }
}
