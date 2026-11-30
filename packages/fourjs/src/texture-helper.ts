import { boxGeometry, BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, type NodeMaterial } from "@fourjs/materials";
import { Mesh, Texture } from "@fourjs/render";

function slicePlanes(
  width: number,
  height: number,
  depth: number,
  count: number,
): BufferGeometry {
  const plane = planeGeometry({ width, height });
  if (count === 1) return plane;
  const positions = new Float32Array(12 * count);
  const uvs = new Float32Array(8 * count);
  const indices =
    count * 4 <= 65536
      ? new Uint16Array(6 * count)
      : new Uint32Array(6 * count);
  for (let i = 0; i < count; i++) {
    positions.set(plane.positions, 12 * i);
    const z = depth * (i / (count - 1) - 0.5);
    for (let j = 0; j < 4; j++) positions[12 * i + 3 * j + 2] = z;
    uvs.set(plane.uvs!, 8 * i);
    for (let j = 0; j < 6; j++) indices[6 * i + j] = 4 * i + plane.indices![j];
  }
  plane.dispose();
  return new BufferGeometry({ positions, uvs, indices });
}

/** A scene mesh sampling a live texture. Arrays and volumes are displayed as translucent stacks of XY slices. */
export class TextureHelper extends Mesh<NodeMaterial> {
  constructor(
    readonly texture: Texture,
    width = 1,
    height = 1,
    depth = 1,
  ) {
    if (
      texture.disposed ||
      ![width, height, depth].every((n) => Number.isFinite(n) && n > 0)
    )
      throw new RangeError(
        "TextureHelper requires a live texture and positive finite dimensions.",
      );
    const dimension = texture.dimension;
    const count =
      dimension === "array" || dimension === "3d" ? texture.depth : 1;
    const graph = new NodeMaterialBuilder();
    const position = graph.attribute("position");
    let coordinate = graph.uv();
    if (dimension === "cube") {
      coordinate = position.normalize();
    } else if (dimension !== "2d") {
      const fraction =
        count === 1
          ? graph.constant(0)
          : position.swizzle("z").divide(depth).add(0.5);
      coordinate = graph.vec3(
        coordinate,
        dimension === "array" ? fraction.multiply(count - 1) : fraction,
      );
    }
    const sample = graph.texture(texture, coordinate);
    graph.output.color = graph.vec4(
      sample.swizzle("xyz"),
      Math.max(1 / count, 0.25),
    );
    const material = graph.build({ transparent: true, side: "double" });
    const geometry =
      dimension === "cube"
        ? boxGeometry({ width, height, depth })
        : slicePlanes(width, height, depth, count);
    super(geometry, material);
  }

  /** Releases the helper's mesh resources. The source texture stays owned by the caller. */
  override dispose(): void {
    super.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
