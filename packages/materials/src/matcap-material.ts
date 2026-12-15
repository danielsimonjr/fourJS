import {
  graphDisplacedPosition,
  type GraphDisplacementOptions,
} from "./graph-displacement.js";
import {
  graphWorldSurfaceNormal,
  type SurfaceNormalMaps,
} from "./graph-surface-normal.js";
import { graphTextureUv } from "./graph-texture-uv.js";
import type { TextureUvTransform } from "./texture-uv-transform.js";
import type { MaterialOptions } from "./material.js";
import {
  graphCameraBasis,
  NodeMaterialBuilder,
  type ShaderExpression,
} from "./node-material-builder.js";
import type { ClassicLightingInputs } from "./subsurface-material.js";
import type { NodeMaterial } from "./node-material.js";
import type { MaterialTexture } from "./texture.js";

/** Capture texture, optional UV-mapped albedo, and shared render state. */
export interface MatcapMaterialOptions
  extends MaterialOptions, GraphDisplacementOptions, SurfaceNormalMaps {
  /** Optional capture image. An absent capture uses the r187 grey gradient. */
  matcap?: MaterialTexture;
  /** Authored albedo UV channel and affine transform. */
  mapTransform?: TextureUvTransform;
  /** Green-channel coverage, multiplied by albedo and vertex alpha. */
  alphaMap?: MaterialTexture;
  alphaMapTransform?: TextureUvTransform;
  /** Fragments below the threshold are discarded. */
  alphaCutoff?: number;
  /** Stochastic object-space alpha coverage. */
  alphaHash?: boolean;
  /** Derive capture normals from the rasterized triangle, including vertex displacement. */
  flatShading?: boolean;
  /** Multiply surface tint by the mesh color stream. */
  vertexColors?: boolean;
  color?: readonly [number, number, number, number];
  map?: MaterialTexture;
}

/**
 * r187 `matcapUV`: projects a view-space normal onto the captured sphere.
 * `direction` is the unit view direction and `normal` the view-space surface
 * normal, exactly as in `nodes/utils/MatcapUV.js`.
 */
export function shaderMatcapUv(
  b: NodeMaterialBuilder,
  direction: ShaderExpression,
  normal: ShaderExpression,
): ShaderExpression {
  const x = b
    .vec3(direction.swizzle("z"), 0, direction.swizzle("x").negate())
    .normalize();
  const y = direction.cross(x);
  return b.vec2(x.dot(normal), y.dot(normal)).multiply(0.495).add(0.5);
}

/** Projects an authored camera-space normal using r187's orthographic or perspective view ray. */
function viewNormalMatcapUv(
  b: NodeMaterialBuilder,
  position: ShaderExpression,
  normal: ShaderExpression,
) {
  const { right, up, w2 } = graphCameraBasis(b);
  const world = b.modelMatrix().multiply(b.vec4(position, 1)).swizzle("xyz");
  const ray = b.light("cameraPosition").subtract(world);
  const direction = b
    .constant([0, 0, 1])
    .mix(
      b.vec3(ray.dot(right), ray.dot(up), ray.dot(right.cross(up))),
      b.constant(1e-12).step(w2),
    )
    .normalize();
  return shaderMatcapUv(b, direction, normal);
}

/**
 * Shades a mesh with the view-relative color of a photographed or painted sphere.
 * The capture needs normals and no UV stream. Use an sRGB texture for a painted
 * image, or a linear texture for authored linear radiance. Capture alpha is ignored.
 */
export function createMatcapMaterial(
  options: MatcapMaterialOptions = {},
  buildInputs?: (
    builder: NodeMaterialBuilder,
  ) => Pick<
    ClassicLightingInputs,
    "color" | "opacity" | "uniforms" | "textures"
  > & { position?: ShaderExpression; normal?: ShaderExpression },
): NodeMaterial {
  const {
    matcap,
    displacementMap,
    displacementScale,
    displacementBias,
    displacementMapTransform,
    color = [1, 1, 1, 1],
    map,
    mapTransform,
    vertexColors,
    flatShading,
    normalMap,
    normalSpace,
    normalScale,
    normalMapTransform,
    bumpMap,
    bumpScale,
    bumpMapTransform,
    alphaMap,
    alphaMapTransform,
    alphaCutoff = 0,
    alphaHash = false,
    ...state
  } = options;
  const builder = new NodeMaterialBuilder();
  const inputs = buildInputs?.(builder);
  const opaque =
    !state.transparent &&
    !state.alphaToCoverage &&
    (!state.blendMode ||
      state.blendMode === "normal" ||
      state.blendMode === "source-over");
  const sampleAlphaMap =
    !inputs?.opacity && alphaMap && (!opaque || alphaCutoff || alphaHash)
      ? alphaMap
      : undefined;
  if (alphaCutoff || alphaHash || opaque)
    builder.alphaDiscard = {
      cutoff: alphaCutoff,
      hash: alphaHash,
      smooth: state.alphaToCoverage,
      ...(inputs && { discardEqual: true }),
      opaque,
    };
  const textures: Record<string, MaterialTexture> = {};
  const uniforms: Record<string, readonly number[]> = {};
  // TSL positionNode assigns the final object-space position after displacement.
  if (inputs?.position) {
    if (builder.typeOf(inputs.position) !== "vec3")
      throw new TypeError("Matcap position input must be a vec3.");
    builder.output.positionOffset = inputs.position.subtract(
      builder.attribute("position"),
    );
  }
  const position = inputs?.position
    ? builder.interpolate(inputs.position)
    : graphDisplacedPosition(
        builder,
        {
          displacementMap,
          displacementScale,
          displacementBias,
          displacementMapTransform,
        },
        textures,
        uniforms,
      );
  const uv = inputs?.normal
    ? viewNormalMatcapUv(builder, position, inputs.normal)
    : builder.matcapUv(
        position,
        graphWorldSurfaceNormal(
          builder,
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
        ),
        undefined,
        true,
      );

  const capture = matcap
    ? builder.sampler("matcap", uv).swizzle("xyz")
    : uv.swizzle("y").multiply(0.6).add(0.2);
  const tint = inputs?.color ?? builder.uniform("tint", "vec4");
  let surface = vertexColors ? tint.multiply(builder.attribute("color")) : tint;
  if (map && !inputs?.color) {
    const uv = graphTextureUv(builder, mapTransform);
    surface = surface.multiply(builder.sampler("map", uv));
  }
  const alpha = surface.swizzle("w");
  builder.output.color = builder.vec4(
    surface.swizzle("xyz").multiply(capture),
    inputs?.opacity
      ? alpha.multiply(inputs.opacity)
      : sampleAlphaMap
        ? alpha.multiply(
            builder
              .sampler("alphaMap", graphTextureUv(builder, alphaMapTransform))
              .swizzle("y"),
          )
        : alpha,
  );
  return builder.build({
    ...state,
    opacity: inputs?.opacity ? 1 : state.opacity,
    uniforms: {
      ...inputs?.uniforms,
      ...uniforms,
      ...(inputs?.color ? {} : { tint: color }),
    },
    textures: {
      ...inputs?.textures,
      ...textures,
      ...(matcap && { matcap }),
      ...(map && !inputs?.color && { map }),
      ...(sampleAlphaMap && { alphaMap: sampleAlphaMap }),
    },
  });
}
