import {
  computeMorphBoundingSphere,
  type BufferGeometry,
} from "@fourjs/geometry";
import { Matrix3, Matrix4, Sphere, Vector3 } from "@fourjs/math";
import { Camera, resolveWorldTransform, type Node } from "@fourjs/scene";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";
import type { ShaderPropertyValue } from "./shader-property-bindings.js";

/** Per-draw metrics for the rendered model or an explicit scene node. */
export type ShaderTransformMember =
  | "world"
  | "inverseWorld"
  | "modelView"
  | "normal"
  | "normalView"
  | "position"
  | "viewPosition"
  | "scale"
  | "direction"
  | "radius";

/**
 * Create a uniform reader for createShaderPropertyUpdates. Without a source,
 * the reader uses the submitted (possibly interpolated) pose. An explicit
 * source resolves its own ancestor chain. Radius uses the drawn geometry and
 * the source transform, including its largest world-axis scale.
 */
export function createShaderTransformReader(
  member: ShaderTransformMember,
  source?: Node,
): (draw: ShaderDrawContext) => ShaderPropertyValue {
  const pose = (draw: ShaderDrawContext) =>
    source ? resolveWorldTransform(source) : draw.item.worldMatrix;
  switch (member) {
    case "world":
      return (draw) => pose(draw).elements;
    case "inverseWorld": {
      const inverse = new Matrix4();
      return (draw) => {
        const world = pose(draw);
        if (world.determinant() === 0) return inverse.elements.fill(0);
        return inverse.copy(world).invert().elements;
      };
    }
    case "modelView": {
      const modelView = new Matrix4();
      return (draw) =>
        modelView.multiplyMatrices(draw.view.camera.viewMatrix, pose(draw))
          .elements;
    }
    case "normal": {
      const normal = new Matrix3();
      return (draw) => normal.getNormalMatrix(pose(draw)).elements;
    }
    case "normalView": {
      const modelView = new Matrix4(),
        normal = new Matrix3();
      return (draw) =>
        normal.getNormalMatrix(
          modelView.multiplyMatrices(draw.view.camera.viewMatrix, pose(draw)),
        ).elements;
    }
    case "position": {
      const position = new Vector3();
      return (draw) => position.setFromMatrixPosition(pose(draw));
    }
    case "viewPosition": {
      const position = new Vector3();
      return (draw) =>
        position
          .setFromMatrixPosition(pose(draw))
          .applyMatrix4(draw.view.camera.viewMatrix);
    }
    case "scale": {
      const scale = new Vector3();
      return (draw) => scale.setFromMatrixScale(pose(draw));
    }
    case "direction": {
      const axis = new Vector3();
      const sign = source instanceof Camera ? -1 : 1;
      return (draw) =>
        axis
          .setFromMatrixColumn(pose(draw), 2)
          .normalize()
          .multiplyScalar(sign);
    }
    case "radius": {
      const radii = new WeakMap<
        BufferGeometry,
        { version: number; radius: number }
      >();
      const sphere = new Sphere();
      return (draw) => {
        const geometry = draw.item.geometry;
        let entry = radii.get(geometry);
        if (entry?.version !== geometry.version) {
          entry = {
            version: geometry.version,
            radius: Math.max(
              0,
              computeMorphBoundingSphere(geometry, sphere).radius,
            ),
          };
          radii.set(geometry, entry);
        }
        return entry.radius * pose(draw).getMaxScaleOnAxis();
      };
    }
  }
}
