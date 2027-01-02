import type { BufferGeometry } from "fourJS/geometry";
import {
  NodeMaterialBuilder,
  ShaderPointMaterial,
  type Material,
  type StandardMaterial,
} from "fourJS/materials";
import { PointCloud } from "fourJS/render";
import type { Node } from "fourJS/scene";
import { pointStyle, type SurfaceOptions } from "./material-options.js";
import { renderState } from "./surface-state.js";

const authored = new WeakMap<Material, ReturnType<typeof pointStyle>>();

/** The point size that the viewport uses for an authored material. */
export function authoredPointStyle(material: Material) {
  return authored.get(material) ?? pointStyle();
}

function pointMaterial(colors: boolean, texture: boolean, cutoff: number) {
  const b = new NodeMaterialBuilder();
  let color = b.uniform("tint", "vec4");
  if (colors) color = color.multiply(b.attribute("color"));
  if (texture) color = color.multiply(b.sampler("albedo", b.attribute("uv")));
  b.output.color = color;
  if (cutoff > 0) b.alphaDiscard = { cutoff };
  return new ShaderPointMaterial(b.graph());
}

/** Render the same point stream as view-facing sprites on WebGL and WebGPU.
 * Keep the original point geometry for mesh exporters and geometry tools. */
export function pointDisplay(source: BufferGeometry) {
  const cloud = new PointCloud(source, pointMaterial(false, false, 0));
  let key = "false:false:0";
  function display(mesh: Node, authoring: boolean) {
    mesh.visible = authoring;
    if (authoring) cloud.parent?.remove(cloud);
    else if (!cloud.parent) mesh.parent?.add(cloud);
  }
  function update(
    material: StandardMaterial,
    options: SurfaceOptions,
    tint: readonly number[],
    order: number,
  ) {
    const colors = material.vertexColors && !!source.colors;
    const texture = !!material.map;
    const cutoff = options.alphaTest ?? 0;
    const variant = colors + ":" + texture + ":" + cutoff;
    if (variant !== key) {
      cloud.material.dispose();
      cloud.material = pointMaterial(colors, texture, cutoff);
      key = variant;
    }
    const target = cloud.material;
    renderState(target, material, options);
    target.side = "double";
    const style = pointStyle(options);
    authored.set(material, style);
    const { size, sizeAttenuation } = style;
    target.sizeAttenuation = sizeAttenuation;
    target.size = size;
    target.setUniform("tint", [
      tint[0],
      tint[1],
      tint[2],
      tint[3] * material.opacity,
    ]);
    if (material.map) target.setTexture("albedo", material.map);
    cloud.renderOrder = order;
  }
  function dispose() {
    cloud.parent?.remove(cloud);
    cloud.material.dispose();
    cloud.dispose();
  }
  return { cloud, display, update, dispose };
}
