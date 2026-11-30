import type { LdrawAsset, LdrawBatch, LdrawPart } from "@fourjs/assets";
import { Matrix3, Matrix4, Vector3 } from "@fourjs/math";

interface PartBatch {
  source: LdrawBatch;
  world: Matrix4;
}

/** Bake a parsed LDraw hierarchy into one construction step, batching surfaces, lines and conditional edges by resolved material. */
export function mergeLdrawParts(asset: LdrawAsset): LdrawAsset {
  const modes = ["triangles", "lines", "conditional"] as const;
  const groups = new Map(
    modes.map((mode) => [mode, new Map<string, PartBatch[]>()]),
  );
  function collect(part: LdrawPart, parent: Matrix4) {
    const world = new Matrix4().multiplyMatrices(
      parent,
      new Matrix4().fromArray(part.matrix),
    );
    for (const source of part.batches) {
      const length = source.positions.length;
      if (
        length % (source.mode === "triangles" ? 9 : 6) ||
        (source.normals && source.normals.length !== length) ||
        (source.mode === "conditional" && source.controls?.length !== length)
      )
        throw new RangeError(
          "LDraw batching requires complete primitives and aligned normal and control streams.",
        );
      const { color } = source;
      const key = JSON.stringify([
        color.name,
        color.color,
        color.edge,
        color.finish,
        color.luminance,
        !!source.normals,
      ]);
      const materials = groups.get(source.mode)!;
      let parts = materials.get(key);
      if (!parts) {
        parts = [];
        materials.set(key, parts);
      }
      parts.push({ source, world });
    }
    for (const child of part.children) collect(child, world);
  }
  collect(asset.root, new Matrix4());
  const v = new Vector3(),
    normalMatrix = new Matrix3();
  const batches: LdrawBatch[] = [];
  for (const [mode, materials] of groups)
    for (const parts of materials.values()) {
      const first = parts[0].source,
        size = parts.reduce((n, p) => n + p.source.positions.length, 0);
      const positions = new Float32Array(size),
        normals = first.normals ? new Float32Array(size) : undefined,
        controls = mode === "conditional" ? new Float32Array(size) : undefined;
      let offset = 0;
      const stride = mode === "triangles" ? 3 : 2;
      for (const { source, world } of parts) {
        const mirrored = world.determinantAffine() < 0;
        if (normals) normalMatrix.getNormalMatrix(world);
        for (let i = 0; i < source.positions.length; i += 3) {
          const corner = (i / 3) % stride;
          const j = mirrored && corner < 2 ? i + (corner === 0 ? 3 : -3) : i;
          v.fromArray(source.positions, j)
            .applyMatrix4(world)
            .toArray(positions, offset + i);
          if (normals)
            v.fromArray(source.normals!, j)
              .applyMatrix3(normalMatrix)
              .normalize()
              .toArray(normals, offset + i);
          if (controls)
            v.fromArray(source.controls!, i)
              .applyMatrix4(world)
              .toArray(controls, offset + i);
        }
        offset += source.positions.length;
      }
      batches.push({ mode, positions, normals, controls, color: first.color });
    }
  return {
    files: asset.files,
    root: {
      ...asset.root,
      matrix: new Float32Array(new Matrix4().elements),
      step: 0,
      children: [],
      batches,
    },
  };
}
