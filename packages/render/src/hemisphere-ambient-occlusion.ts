import {
  ShaderGraphBuilder,
  shaderPerspectiveDepthToViewZ,
  shaderViewZToOrthographicDepth,
  type ShaderExpression,
  type ShaderGraph,
} from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import type { EffectRenderPass, GraphEffect } from "./effect-pass.js";
import { sampling } from "./poisson-sampling.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

/**
 * Inputs for {@link createHemisphereAmbientOcclusionPass}, the fourJS port of
 * r187 `SSAOShader.js`.
 */
export interface HemisphereAmbientOcclusionOptions {
  /** Scene colour and sampleable depth produced by the same camera. */
  readonly source: RenderTarget;
  readonly camera: Camera;
  readonly target?: RenderTarget | null;
  /**
   * The constant kernel, one view-space `vec3` per sample, reoriented into
   * each fragment's tangent frame. r187 `SSAOPass` fills this with random unit
   * vectors scaled by `lerp(0.1, 1, t²)`; a reproducible comparison supplies
   * its own constants, which makes the pass a pure function of its inputs.
   */
  readonly kernel: readonly (readonly [number, number, number])[];
  /**
   * Optional packed view normals (`normalize(n) * 0.5 + 0.5`, alpha unused).
   * Without one the normal is the reconstructed position's screen-space
   * derivative cross product — the same fallback
   * {@link createScalableObscurancePasses} takes.
   */
  readonly normals?: Texture | RenderTargetTexture;
  /**
   * Optional repeating rotation tile, sampled at `uv * resolution / 4` — r187
   * `SSAOShader`'s `noiseScale` — and read from its red channel only.
   */
  readonly noise?: Texture | RenderTargetTexture;
  /** View-space sample reach. Defaults to eight, r187's `SSAOPass` value. */
  readonly kernelRadius?: number;
  /** Smallest accepted linear-depth gap. Defaults to the module's 0.005. */
  readonly minDistance?: number;
  /** Largest accepted linear-depth gap. Defaults to the module's 0.05. */
  readonly maxDistance?: number;
  /**
   * Optional red-channel window-depth texture sampled in place of the
   * source's own depth attachment. The #1409e scene-input harness stores
   * window depth in the red channel of a half-float copy, and r187
   * `SSAOShader.getDepth` reads `texture2D(tDepth, uv).x` from exactly that
   * copy, so feeding it here makes the two sides sample one depth image.
   */
  readonly depthTexture?: Texture | RenderTargetTexture;
}

/**
 * r187 `SSAOShader.js`'s fragment body for the module's default
 * `PERSPECTIVE_CAMERA: 1`, as a screen graph.
 *
 * The shader's orthographic arm reads the attachment as linear depth already —
 * a different quantity from the window depth this pass samples — so only the
 * perspective branch exists here.
 */
function ssaoGraph(
  kernel: readonly (readonly [number, number, number])[],
  mapped: boolean,
  noisy: boolean,
): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    { uv, one, small, depth, origin } = sampling(b);
  let raw: ShaderExpression;
  if (mapped)
    raw = b.sampler("normals", uv).swizzle("xyz").multiply(2).subtract(one);
  else {
    // Without a normal map the surface normal is the reconstructed position's
    // derivative cross product, oriented towards the eye the way
    // `createScalableObscurancePasses` orients its own fallback.
    const face = origin.dFdx().cross(origin.dFdy());
    raw = face
      .divide(face.length().max(small))
      .multiply(face.dot(origin).step(0).multiply(2).subtract(1));
  }
  const normal = raw.divide(raw.length().max(small));
  // `vec3 random = vec3( texture2D( tNoise, vUv * noiseScale ).r );`
  const scalar = noisy
    ? b
        .sampler("noise", uv.multiply(b.uniform("noiseScale", "vec2")))
        .swizzle("x")
    : b.constant(0.5);
  const random = b.vec3(scalar, scalar, scalar);
  // `tangent = normalize( random - viewNormal * dot( random, viewNormal ) )`
  const projected = random.subtract(normal.multiply(random.dot(normal)));
  const tangent = projected.divide(projected.length().max(small));
  // `mat3 kernelMatrix = mat3( tangent, bitangent, viewNormal )`
  const frame = b.matrixFromColumns(tangent, normal.cross(tangent), normal);
  const nearFar = b.uniform("nearFar", "vec2"),
    thresholds = b.uniform("thresholds", "vec2"),
    radius = b.uniform("radius", "float"),
    projection = b.uniform("projection", "mat4");
  const near = nearFar.swizzle("x"),
    far = nearFar.swizzle("y");
  // `getLinearDepth( uv )` decodes a **depth texture** value; `sampleDepth`
  // remaps the sample point's **view-space z** directly, without the decode.
  // The decode's reversed arm is selected by a uniform, not baked at build:
  // `EffectRenderPass` graphs are constructed once and a caller may flip
  // `reversedDepthBuffer` between frames (the same reason every matrix here is
  // a getter). `n*f / ((n-f)d - n)` versus `n*f / ((f-n)d - f)`.
  const reversed = b.uniform("reversed", "float");
  const linearDepth = (d: ShaderExpression) =>
    shaderViewZToOrthographicDepth(
      b,
      shaderPerspectiveDepthToViewZ(b, d, near, far, false).mix(
        shaderPerspectiveDepthToViewZ(b, d, near, far, true),
        reversed,
      ),
      near,
      far,
    );
  const linearViewZ = (z: ShaderExpression) =>
    shaderViewZToOrthographicDepth(b, z, near, far);
  let occluded = b.constant(0);
  for (let i = 0; i < kernel.length; i++) {
    const entry = kernel[i];
    const point = origin.add(
      frame
        .multiply(b.constant([entry[0], entry[1], entry[2]]))
        .multiply(radius),
    );
    const clip = projection.multiply(b.vec4(point, one));
    const sampleUv = clip
      .swizzle("xy")
      .divide(clip.swizzle("w").max(small))
      .multiply(0.5)
      .add(0.5);
    // `delta = sampleDepth - realDepth`, kept when
    // `delta > minDistance && delta < maxDistance`.
    const gap = linearViewZ(point.swizzle("z")).subtract(
      linearDepth(depth(sampleUv)),
    );
    occluded = occluded.add(
      thresholds
        .swizzle("x")
        .step(gap)
        .multiply(gap.step(thresholds.swizzle("y"))),
    );
  }
  const visibility = one.subtract(occluded.divide(kernel.length).saturate());
  // `gl_FragColor = vec4( vec3( 1.0 - occlusion ), 1.0 )`, and the shader's
  // `vec4( 1.0 )` arm where the depth is the clear value — `1.0` forward,
  // `0.0` when the buffer is reversed (`depthThreshold` in the module).
  const isBackground = depth(uv)
    .subtract(one.mix(b.constant(0), reversed))
    .abs()
    .step(1e-7);
  const value = visibility.mix(one, isBackground);
  b.output.color = b.vec4(value, value, value, one);
  return b.graph();
}

/**
 * Builds r187 `SSAOShader.js`'s screen-space occlusion: a constant hemisphere
 * kernel reoriented into each fragment's tangent frame, each sample projected
 * back to the screen and counted when its linear depth sits between
 * `minDistance` and `maxDistance` beyond the sampled depth. The output is the
 * shader's own `vec4(vec3(1 - occlusion), 1)` — a visibility buffer, not a
 * composited frame — and `vec4(1)` wherever the depth is the clear value.
 *
 * This is a different estimator from {@link createAmbientOcclusionPass}
 * (paired depth horizons) and {@link createScalableObscurancePasses} (SAO's
 * scaled spiral), so it is its own pass: `kernelRadius` is a view-space sample
 * reach and the two thresholds are absolute linear-depth gaps, neither of
 * which maps onto those passes' parameters.
 */
export function createHemisphereAmbientOcclusionPass(
  options: HemisphereAmbientOcclusionOptions,
): EffectRenderPass {
  const {
    source,
    camera,
    target = null,
    kernel,
    normals,
    noise,
    kernelRadius = 8,
    minDistance = 0.005,
    maxDistance = 0.05,
    depthTexture,
  } = options;
  if (
    !(source.depthTexture || depthTexture) ||
    source === target ||
    kernel.length === 0 ||
    kernel.length > 32 ||
    kernel.some(
      (vector) =>
        vector.length !== 3 || !vector.every((value) => Number.isFinite(value)),
    )
  )
    throw new RangeError(
      "Hemisphere occlusion needs sampleable depth, a distinct destination and finite vec3 kernel entries.",
    );
  if (
    ![kernelRadius, minDistance, maxDistance].every(Number.isFinite) ||
    kernelRadius < 0 ||
    minDistance < 0 ||
    maxDistance <= minDistance
  )
    throw new RangeError(
      "Hemisphere occlusion needs a nonnegative radius and 0 <= minDistance < maxDistance.",
    );
  if (normals && "renderTarget" in normals && normals.renderTarget === target)
    throw new RangeError(
      "Hemisphere occlusion normals cannot alias its output.",
    );
  if (noise && "renderTarget" in noise && noise.renderTarget === target)
    throw new RangeError("Hemisphere occlusion noise cannot alias its output.");
  const mapped = Boolean(normals),
    noisy = Boolean(noise),
    matrix = new Matrix4();
  const textures: Record<string, Texture | RenderTargetTexture> = {
    ...(normals ? { normals } : {}),
    ...(noise ? { noise } : {}),
  };
  const effect: GraphEffect = {
    kind: "graph",
    graph: ssaoGraph(kernel, mapped, noisy),
    ...(depthTexture
      ? { textures: { ...textures, sourceDepth: depthTexture } }
      : {
          sourceDepth: true as const,
          ...(Object.keys(textures).length > 0 ? { textures } : {}),
        }),
    uniforms: {
      radius: kernelRadius,
      thresholds: [minDistance, maxDistance],
      get reversed() {
        return Number(source.reversedDepthBuffer);
      },
      get nearFar() {
        return [camera.near, camera.far];
      },
      /** The screen-sampling helper's unprojection: `zero-to-one` is the
       * normalized clip depth every depth attachment and copy in this pass
       * holds. */
      get inverse() {
        return Array.from(
          copyCameraProjection(
            camera,
            matrix,
            source.reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
          ).invert().elements,
        );
      },
      ...(noisy
        ? {
            get noiseScale() {
              return [source.width / 4, source.height / 4];
            },
          }
        : {}),
      get projection() {
        return Array.from(
          copyCameraProjection(
            camera,
            matrix,
            source.reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
          ).elements,
        );
      },
    },
  };
  return { kind: "effect", source: source.colorTexture, target, effect };
}
