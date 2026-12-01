import type {
  ShaderGraphBuilder,
  ShaderExpression,
  ShaderOperand,
} from "./node-material-builder.js";

/** Camera-facing axes and optional world-space center for a surface billboard. */
export interface ShaderBillboardOptions {
  position?: ShaderOperand;
  horizontal?: boolean;
  vertical?: boolean;
  horizontalRotation?: boolean;
}

/** Returns a clip-space vertex position for a billboard, using the active view and model transforms. */
export function shaderBillboard(
  b: ShaderGraphBuilder,
  options: ShaderBillboardOptions = {},
): ShaderExpression {
  const model = b.modelMatrix(),
    vp = b.viewProjection(),
    local = b.attribute("position");
  const column = (m: ShaderExpression, axis: readonly number[]) =>
    m.multiply(axis).swizzle("xyz");
  const x = column(model, [1, 0, 0, 0]),
    y = column(model, [0, 1, 0, 0]);
  const center =
    options.position === undefined
      ? column(model, [0, 0, 0, 1])
      : b.expression(options.position);
  let right: ShaderExpression, up: ShaderExpression, forward: ShaderExpression;
  if (options.horizontalRotation) {
    const delta = b.light("cameraPosition").subtract(center);
    const look = b.vec3(delta.swizzle("x"), 0, delta.swizzle("z"));
    const dir = look
      .length()
      .compare(">", 0)
      .choose(look.normalize(), [0, 0, 1]);
    right = b
      .vec3(dir.swizzle("z"), 0, dir.swizzle("x").negate())
      .multiply(x.length());
    up = b.vec3(0, y.length(), 0);
    forward = dir.multiply(column(model, [0, 0, 1, 0]).length());
  } else {
    const transposed = b.unary("transpose", vp);
    const w = column(transposed, [0, 0, 0, 1]);
    // Lens shifts add a component along clip W to each projected screen axis.
    // Removing it also works for orthographic projection, where W.xyz is zero.
    const cameraAxis = (axis: readonly number[]) => {
      const row = column(transposed, axis);
      return row
        .subtract(w.multiply(row.dot(w).divide(w.dot(w).max(1e-12))))
        .normalize();
    };
    const cameraRight = cameraAxis([1, 0, 0, 0]),
      cameraUp = cameraAxis([0, 1, 0, 0]);
    right = options.horizontal === false ? x : cameraRight.multiply(x.length());
    up = options.vertical ? cameraUp.multiply(y.length()) : y;
    // The r187 view-facing path sets the forward column to unit length.
    forward = cameraRight.cross(cameraUp);
  }
  const world = center
    .add(right.multiply(local.swizzle("x")))
    .add(up.multiply(local.swizzle("y")))
    .add(forward.multiply(local.swizzle("z")));
  return vp.multiply(b.vec4(world, 1));
}
