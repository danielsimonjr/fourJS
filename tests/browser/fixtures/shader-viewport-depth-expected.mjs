const EPSILON = 1e-6;

/** Independent expected values for r187 viewport depth conversions. */
export function expectedViewportDepth(
  op,
  near,
  far,
  viewZ,
  depth,
  reversed,
  logarithmic,
) {
  if (op === "viewZToOrthographicDepth") return (viewZ + near) / (near - far);
  if (op === "viewZToReversedOrthographicDepth")
    return (viewZ + far) / (far - near);
  if (op === "viewZToPerspectiveDepth")
    return ((near + viewZ) * far) / ((far - near) * viewZ);
  if (op === "viewZToReversedPerspectiveDepth")
    return (near * (viewZ + far)) / (viewZ * (near - far));
  if (op === "orthographicDepthToViewZ")
    return reversed ? (far - near) * depth - far : (near - far) * depth - near;
  if (op === "perspectiveDepthToViewZ")
    return reversed
      ? (near * far) / ((near - far) * depth - near)
      : (near * far) / ((far - near) * depth - far);
  if (op === "viewZToLogarithmicDepth") {
    const clamped = Math.max(near, EPSILON);
    return Math.log2(-viewZ / clamped) / Math.log2(far / clamped);
  }
  if (op === "logarithmicDepthToViewZ")
    return -(Math.E ** (depth * Math.log(far / near))) * near;
  if (op === "projectionDepth") {
    if (!logarithmic) return depth;
    const vz = -(Math.E ** (depth * Math.log(far / near))) * near;
    return ((near + vz) * far) / ((far - near) * vz);
  }
  if (op === "viewportLinearFromDepth") {
    const vz = reversed
      ? (near * far) / ((near - far) * depth - near)
      : (near * far) / ((far - near) * depth - far);
    return (vz + near) / (near - far);
  }
  return 0;
}
