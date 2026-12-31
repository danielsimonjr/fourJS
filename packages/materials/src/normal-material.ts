import {
  graphDisplacedPosition,
  type GraphDisplacementOptions,
} from "./graph-displacement.js";
import {
  graphWorldSurfaceNormal,
  type SurfaceNormalMaps,
} from "./graph-surface-normal.js";
import type { MaterialOptions } from "./material.js";
import {
  NodeMaterialBuilder,
  type ShaderExpression,
} from "./node-material-builder.js";
import type { NodeMaterial } from "./node-material.js";
import type { MaterialTexture } from "./texture.js";

/** Surface normal visualization with smooth or faceted shading and vertex displacement. */
export interface NormalMaterialOptions
  extends MaterialOptions, GraphDisplacementOptions, SurfaceNormalMaps {
  flatShading?: boolean;
  /** Write authored opacity even when blending is disabled, as r187 normal node materials do. */
  preserveOpacity?: boolean;
  /** Interpret packed normal RGB as sRGB before writing linear color, as in r187 MeshNormalNodeMaterial. */
  packedColorSpace?: "linear" | "srgb";
}

/** Encodes normalized camera-space normals as linear RGB using the r187 MeshNormalMaterial convention. */
export function createNormalMaterial(
  options: NormalMaterialOptions = {},
  buildInputs?: (builder: NodeMaterialBuilder) => {
    /** Final local-space vertex position, taking precedence over displacement. */
    position?: ShaderExpression;
    normal?: ShaderExpression;
    opacity?: ShaderExpression;
    uniforms?: Readonly<Record<string, number | readonly number[]>>;
    textures?: Readonly<Record<string, MaterialTexture>>;
  },
): NodeMaterial {
  const {
    preserveOpacity = false,
    packedColorSpace = "linear",
    flatShading,
    normalMap,
    normalSpace,
    normalScale,
    normalMapTransform,
    bumpMap,
    bumpScale,
    bumpMapTransform,
    displacementMap,
    displacementScale,
    displacementBias,
    displacementMapTransform,
    ...state
  } = options;
  const b = new NodeMaterialBuilder();
  const inputs = buildInputs?.(b);
  const textures: Record<string, MaterialTexture> = {};
  const uniforms: Record<string, readonly number[]> = {};
  if (inputs?.position) {
    if (b.typeOf(inputs.position) !== "vec3")
      throw new TypeError("Expected a vec3 normal material position.");
    b.output.positionOffset = inputs.position.subtract(b.attribute("position"));
  }
  const position = inputs?.position
    ? b.interpolate(inputs.position)
    : graphDisplacedPosition(
        b,
        {
          displacementMap,
          displacementScale,
          displacementBias,
          displacementMapTransform,
        },
        textures,
        uniforms,
      );
  function surfaceViewNormal() {
    const normal = graphWorldSurfaceNormal(
      b,
      position,
      {
        flatShading,
        normalMap,
        normalSpace,
        normalScale,
        normalMapTransform,
        bumpMap,
        bumpScale,
        bumpMapTransform,
        side: state.side,
      },
      textures,
      uniforms,
    );
    // Remove off-center perspective offsets from the projection's right and up rows.
    const rows = b.viewProjection().transpose();
    const w = rows.multiply([0, 0, 0, 1]).swizzle("xyz");
    const axis = (v: readonly number[]) => {
      const row = rows.multiply(v).swizzle("xyz");
      return row
        .subtract(w.multiply(row.dot(w).divide(w.dot(w).max(1e-12))))
        .normalize();
    };
    const right = axis([1, 0, 0, 0]),
      up = axis([0, 1, 0, 0]);
    return b.vec3(
      right.dot(normal),
      up.dot(normal),
      right.cross(up).dot(normal),
    );
  }
  const viewNormal = inputs?.normal ?? surfaceViewNormal();
  if (
    b.typeOf(viewNormal) !== "vec3" ||
    (inputs?.opacity && b.typeOf(inputs.opacity) !== "float")
  )
    throw new TypeError("Expected a vec3 normal and float opacity.");
  if (
    !preserveOpacity &&
    !state.transparent &&
    !state.alphaToCoverage &&
    (!state.blendMode ||
      state.blendMode === "normal" ||
      state.blendMode === "source-over")
  )
    b.alphaDiscard = { opaque: true };
  let packed = viewNormal.packNormalToRGB();
  if (packedColorSpace === "srgb") {
    const low = packed.multiply(0.0773993808),
      high = packed.multiply(0.9478672986).add(0.0521327014).pow(2.4);
    packed = low.mix(
      high,
      b.constant([0.04045, 0.04045, 0.04045]).step(packed),
    );
  }
  b.output.color = b.vec4(packed, inputs?.opacity ?? 1);
  return b.build({
    ...state,
    opacity: inputs?.opacity ? 1 : state.opacity,
    textures: { ...textures, ...inputs?.textures },
    uniforms: { ...uniforms, ...inputs?.uniforms },
  });
}
