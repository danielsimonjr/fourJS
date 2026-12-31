import type { NodeMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import { HemisphereLight, type Node } from "@fourjs/scene";
import { setShaderDrawHooks, type ShaderDrawContext } from "@fourjs/render";

// One constant and three slopes describe the complete sky/ground contribution
// for any number of hemispheres. Share the result only within one view of one
// draw invocation. The cache retains neither the scene nor the renderer.
const coefficients = new Float32Array(12);
const names = [
  "hemisphereConstant",
  "hemisphereY",
  "hemisphereZ",
  "hemisphereX",
];
const rgb = names.map((_, i) => coefficients.subarray(3 * i, 3 * i + 3));
const axis = new Vector3();
let lastFrame = -1,
  lastView = -1;

function collect(node: Node, mask: number) {
  if (!node.enabled || !node.visible) return;
  if (node instanceof HemisphereLight && (node.layers & mask) !== 0)
    node.addHemisphereCoefficients(coefficients, axis);
  for (const child of node.children) collect(child, mask);
}

/** Populate the opt-in diffuse hemisphere uniforms using this camera's visible scene lights. */
export function bindHemispheres(graph: NodeMaterial) {
  setShaderDrawHooks(graph, { material: hemisphereHook(graph) });
}

/** Populate one graph's diffuse coefficients alongside its other draw hooks. */
export function hemisphereHook(graph: NodeMaterial) {
  return ({ frameId, viewIndex, scene, view }: ShaderDrawContext) => {
    if (lastFrame !== frameId || lastView !== viewIndex) {
      coefficients.fill(0);
      collect(scene, view.layerMask ?? view.camera.layers);
      lastFrame = frameId;
      lastView = viewIndex;
    }
    for (let i = 0; i < names.length; i++) graph.setUniform(names[i], rgb[i]);
  };
}
