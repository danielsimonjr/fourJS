import type { Vector3 } from "@fourjs/math";
import type { VoxelMipLevel } from "@fourjs/render";

/** Builds six signed-axis blocks per coarse level, compositing the front child over the back. */
export function directionalVoxelMips(
  fine: VoxelMipLevel,
  opacity: readonly VoxelMipLevel[],
  surfaces: Uint32Array,
  normals: readonly Vector3[],
): VoxelMipLevel[] {
  const chain: VoxelMipLevel[] = [];
  for (let level = 1; level < opacity.length; level++) {
    const { width, height, depth } = opacity[level],
      parent = opacity[level - 1],
      source = chain[level - 2] ?? fine;
    const packed = width * 6;
    const data = new Float32Array(4 * packed * height * depth);
    for (let direction = 0; direction < 6; direction++) {
      const axis = direction >> 1,
        sign = direction % 2 === 0 ? 1 : -1;
      const strides = [1, parent.width, parent.width * parent.height];
      for (let z = 0; z < depth; z++)
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const dst = 4 * (direction * width + x + packed * (y + height * z));
            for (let i = 0; i < 8; i++) {
              const cx = 2 * x + (i & 1),
                cy = 2 * y + ((i >> 1) & 1),
                cz = 2 * z + ((i >> 2) & 1);
              const cell = cx + parent.width * (cy + parent.height * cz);
              const isFront = ((i >> axis) & 1) === (sign > 0 ? 0 : 1);
              const front = isFront ? cell : cell - sign * strides[axis];
              let weight = isFront ? 1 : 1 - parent.data[4 * front + axis];
              let src = cell;
              if (level === 1) {
                const normal = normals[surfaces[cell] - 1];
                if (!normal) continue;
                // Upstream stores the normal in an RGBA8 UNORM texture before filtering.
                const decoded =
                  (Math.round(255 * (normal.getComponent(axis) * 0.5 + 0.5)) /
                    255) *
                    2 -
                  1;
                const t = Math.max(0, Math.min(1, (-sign * decoded) / 0.3));
                weight *= t * t * (3 - 2 * t);
              } else
                src =
                  cx +
                  direction * parent.width +
                  source.width * (cy + parent.height * cz);
              for (let k = 0; k < 4; k++)
                data[dst + k] += 0.25 * weight * source.data[4 * src + k];
            }
          }
    }
    chain.push({ width: packed, height, depth, data });
  }
  return chain;
}
