import { isViewMirrored, renderItemFace } from "@fourjs/render";
import { applyGlFace } from "./gl-material-face.js";
import { GlPolygonOffset } from "./gl-polygon-offset.js";
import {
  glDepthFunc,
  glProjection,
  setClipControl,
} from "./gl-reversed-depth.js";
/**
 * The WebGL 2 picking service (§71, §62; RFC 0005, 2026-08-28) — the id-buffer
 * pass and its asynchronous read-back, reached only through
 * {@link registerPickingPipeline}.
 *
 * ## What one pass draws
 *
 * `@fourjs/render`'s `PickingService` contract, executed: the service owns an
 * offscreen `RenderTarget` sized to the drawing buffer, builds the **same
 * render list the frame builds** (`buildRenderList` → `buildViewRenderList`
 * with the view's own frustum, in the same §66 order — order *is* the picture
 * for co-planar 2D content), and draws every item through one flat id program
 * whose colour is the candidate's table index + 1 (`encodePickId`).
 * The table is traversal-ordered and rebuilt per pass
 * (`collectPickCandidates` — the §33 obligations live there); a sorted item
 * joins back to its table index through its `worldMatrix` **object**, which
 * the non-interpolated builder documents as the node's own.
 *
 * Per-item state mirrors what decides *which surface is on top* in the real
 * frame — depth test/write, colour write, and §67's clip stencils (mask
 * draws write their bit plane with colour off; clipped content tests it), so
 * a scrolled-away list row does not pick — and deliberately nothing else:
 *
 * - **blending is ignored** — a transparent surface writes its id over its
 *   full geometry; per-texel alpha accuracy is §71's `"pixel"` strategy, the
 *   CPU tier `@fourjs/input`'s `PickableAlphaMask` ships (RFC 0005
 *   alternative D, adopted);
 * - **`material.stencil` (R-7's hand-composed tier) is not applied** — the
 *   id target carries stencil bits only for §67 clips, and a hand-composed
 *   mask is the author's picture, not the engine's to reproduce here;
 * - **skinned items draw through {@link SkinnedIdProgram}** — the §54
 *   skin vertex (`SKINNING_GLSL` from `gl-skinning-glsl.ts`, not
 *   `gl-skinning.ts`, so this module does not link the colour pair) plus
 *   the id fragment, so a deformed silhouette picks as the colour pass
 *   does. A compile failure skips (bounds). A bind-pose id remains a
 *   different picture; this program is the third application of that
 *   exclusion. WebGPU draws the same silhouette through a private skinned
 *   id pipeline in `wgpu-picking.ts` (not a `SkinnedIdProgram` class);
 * - **particle items write one id for the whole system** — §36's batched
 *   item has one node and no per-particle geometry, so the pass instances
 *   the shared unit quad through {@link ParticleIdProgram} (the §36
 *   billboard vertex, a flat `pickId` fragment) and encodes the emitter's
 *   table index. Trails are not drawn. The bounds tier still serves a
 *   zero-count system, which issues no instanced draw.
 *
 * ## The read-back is asynchronous, honestly (§61; RFC 0005 §4)
 *
 * `pick` reads one texel. Where the context has the fence entry points
 * (`PIXEL_PACK_BUFFER` + `fenceSync`/`clientWaitSync`/`getBufferSubData` —
 * core WebGL 2, optional on doubles), the read is **non-stalling**: issued
 * into a pack buffer, polled without blocking, copied back once the GPU
 * signals. Where they are absent the stalling `readPixels` answers — same
 * shape, same `Promise`, one frame less honest about latency. §96's
 * cross-origin hazard is enforced by the browser itself: a tainted surface
 * makes `readPixels` throw, and that failure is reported (a rejection), never
 * masked.
 *
 * ## Cost discipline (pipeline-cost law, R-6)
 *
 * Nothing here is reachable from `WebglRenderer` — it resolves the registry
 * slot (`gl-picking-registry.ts`) and this module links only when the
 * application calls {@link registerPickingPipeline}. The id program compiles
 * lazily on the first pass, never at registration or creation, so a scene
 * that registers and never picks issues its byte-identical GL sequence — and
 * a pass restores every piece of GL state it touched to the renderer's
 * between-frames baseline, so the *next* frame's transcript is byte-identical
 * too (asserted in `tests/integration/pixel-picking.test.ts`).
 */

import {
  CUTOUT_VERTEX_INPUT,
  CUTOUT_FRAGMENT,
  GlCutoutUniforms,
} from "./gl-cutout.js";
import { DEV, FourError, devWarnOnce } from "@fourjs/core";
import { Frustum, Matrix4 } from "@fourjs/math";
import {
  RenderTarget,
  MAX_SKINNING_JOINTS,
  assertEncodableCandidateCount,
  buildRenderList,
  buildViewRenderList,
  collectPickCandidatesStamped,
  decodePickId,
  decodePickRegion,
  intersectScissor,
  type PixelRect,
  resolvePickRegion,
  resolvePickViewport,
  requirePickPass,
  type PickRegionRequest,
  type PickRegionResult,
  encodePickId,
  type PickRequest,
  type PickResult,
  type PickingService,
  type RenderItem,
  type RenderItemClip,
} from "@fourjs/render";

import { drawGeometryRange, type GeometryCache } from "./gl-geometry.js";
import {
  PARTICLE_VERTEX_SHADER_SOURCE,
  type ParticleBatchCache,
  type ParticleGlContext,
} from "./gl-particles.js";
import {
  setPickingServiceFactory,
  type PickingRendererHost,
} from "./gl-picking-registry.js";
import {
  GL,
  GL_COMPARES,
  GL_STENCIL_OPS,
  createLinkedProgram,
  uploadMatrix4,
  requireUniform,
  type GlProgramHandle,
  type GlUniformLocation,
  type WebglContext,
} from "./gl-program.js";
import { paletteStores } from "./gl-skinning-registry.js";
import type { RenderTargetRecord } from "./gl-render-target.js";
import {
  SKINNING_GLSL,
  SKINNING_TEXTURE_GLSL,
  JOINT_TEXTURE_UNIT,
  JointPaletteTextures,
} from "./gl-skinning-glsl.js";

/**
 * The subtree root an update draws and the viewport it draws it into — read
 * off the `PickingService` interface rather than imported from `@fourjs/scene`:
 * this package depends on `core`, `math`, and `render` only (plan §3.1,
 * frozen), and `Parameters<…>` yields exactly the `Node` and `Viewport` types
 * the interface declares — `webgl-renderer.ts`'s `RenderRoot` move.
 */
type PickRoot = Parameters<PickingService["update"]>[0];

/** One viewport, derived as {@link PickRoot} is. */
type PickView = Parameters<PickingService["update"]>[1];

/**
 * The GL enumerants only the picking read-back uses — the `PARTICLE_GL`
 * precedent: kept beside their one consumer rather than widening the shared
 * {@link GL} object every `WebglRenderer` bundle carries.
 */
export const PICKING_GL = {
  /** `GL_PIXEL_PACK_BUFFER` — the non-stalling read-back's destination. */
  PIXEL_PACK_BUFFER: 0x88eb,
  /** `GL_STREAM_READ` — written by GL once, read back by the CPU once. */
  STREAM_READ: 0x88e1,
  /** `GL_SYNC_GPU_COMMANDS_COMPLETE` — the only condition `fenceSync` accepts. */
  SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
  /** `GL_SYNC_FLUSH_COMMANDS_BIT` — flush on the first wait, so the fence is reachable. */
  SYNC_FLUSH_COMMANDS_BIT: 0x00000001,
  /** `GL_ALREADY_SIGNALED`. */
  ALREADY_SIGNALED: 0x911a,
  /** `GL_TIMEOUT_EXPIRED` — not yet; poll again. */
  TIMEOUT_EXPIRED: 0x911b,
  /** `GL_CONDITION_SATISFIED`. */
  CONDITION_SATISFIED: 0x911c,
  /** `GL_WAIT_FAILED` — the wait itself failed (a lost context, typically). */
  WAIT_FAILED: 0x911d,
} as const;

/** All eight stencil bits — the write mask's between-frames baseline. */
const STENCIL_ALL_BITS = 0xff;

/**
 * The id pass's vertex stage: the unlit program's `gl_Position` expression
 * exactly — same attribute slot, same `viewProjection · model` split — so
 * every surface item rasterises the *same fragments* its real draw does
 * (§55's sprite quad included: its vertex stage is this same expression, uv
 * derivation aside).
 */
const ID_VERTEX_SHADER_SOURCE = `#version 300 es
layout(location = 0) in vec3 position;
${CUTOUT_VERTEX_INPUT}

uniform mat4 viewProjection;
uniform mat4 model;

void main() {
  maskUv = uv;
  maskColorAlpha = vertexColor.a;
  gl_PointSize = 1.0;
  gl_Position = viewProjection * model * vec4(position, 1.0);
}
`;

/**
 * The id pass's fragment stage: one flat RGBA8 id, no arithmetic
 * (`encodePickId` for the encoding). `highp` for the unlit fragment
 * stage's reason.
 */
const ID_FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

uniform vec4 pickId;

out vec4 fragColor;

void main() {
  fragColor = pickId;
}
`;

/**
 * The compiled id program — `UnlitProgram`'s creation and upload discipline
 * over the two sources above. Compiled lazily by {@link WebglPickingService}
 * on its first pass, never at registration or service creation.
 */
export class IdPassProgram {
  readonly cutout: GlCutoutUniforms;
  readonly #gl: WebglContext;

  readonly #program: GlProgramHandle;

  readonly #viewProjectionLocation: GlUniformLocation;

  readonly #modelLocation: GlUniformLocation;

  readonly #idLocation: GlUniformLocation;

  #disposed = false;

  private constructor(
    gl: WebglContext,
    program: GlProgramHandle,
    viewProjectionLocation: GlUniformLocation,
    modelLocation: GlUniformLocation,
    idLocation: GlUniformLocation,
  ) {
    this.cutout = new GlCutoutUniforms(gl, program, "pick-id");
    this.#gl = gl;
    this.#program = program;
    this.#viewProjectionLocation = viewProjectionLocation;
    this.#modelLocation = modelLocation;
    this.#idLocation = idLocation;
  }

  /**
   * Compiles and links the id program on `gl` — `UnlitProgram.create`'s
   * contract: throws `SHADER_COMPILATION_FAILED` (§89) with the driver's log
   * attached, deletes shader objects on every path.
   */
  static create(gl: WebglContext): IdPassProgram {
    const program = createLinkedProgram(
      gl,
      "pick-id",
      ID_VERTEX_SHADER_SOURCE,
      ID_FRAGMENT_SHADER_SOURCE.replace(
        "out vec4 fragColor;",
        `${CUTOUT_FRAGMENT}\nout vec4 fragColor;`,
      ).replace(
        "  fragColor = pickId;",
        "  applyCutout();\n  fragColor = pickId;",
      ),
    );
    try {
      return new IdPassProgram(
        gl,
        program,
        requireUniform(gl, program, "viewProjection", "pick-id"),
        requireUniform(gl, program, "model", "pick-id"),
        requireUniform(gl, program, "pickId", "pick-id"),
      );
    } catch (error: unknown) {
      gl.deleteProgram(program);
      throw error;
    }
  }

  /** Whether {@link IdPassProgram.dispose} has run. */
  get disposed(): boolean {
    return this.#disposed;
  }

  /** Makes this the current program. Once per pass, before any upload. */
  use(): void {
    this.#gl.useProgram(this.#program);
  }

  /** Uploads `projection * view` for the pass. Column-major (§7b). */
  setViewProjection(matrix: Matrix4): void {
    uploadMatrix4(this.#gl, this.#viewProjectionLocation, matrix);
  }

  /** Uploads one item's world matrix. */
  setModel(matrix: Matrix4): void {
    uploadMatrix4(this.#gl, this.#modelLocation, matrix);
  }

  /** Uploads one encoded id colour (`encodePickId`'s four floats). */
  setId(encoded: Float32Array): void {
    this.#gl.uniform4fv(this.#idLocation, encoded);
  }

  /** Deletes the GL program (§83). Idempotent; live context only. */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#gl.deleteProgram(this.#program);
  }
}

/**
 * The instanced id program for §36 particle systems — the billboard vertex
 * {@link PARTICLE_VERTEX_SHADER_SOURCE} shares with `ParticleProgram`, and
 * the id fragment's flat `pickId`. One colour for the whole emitter, never a
 * per-particle id. Compiled lazily on the service's **first particle item**,
 * never at registration or construction.
 */
export class ParticleIdProgram {
  readonly #gl: WebglContext;

  readonly #program: GlProgramHandle;

  readonly #projectionLocation: GlUniformLocation;

  readonly #viewLocation: GlUniformLocation;

  readonly #modelLocation: GlUniformLocation;

  readonly #idLocation: GlUniformLocation;

  #disposed = false;

  private constructor(
    gl: WebglContext,
    program: GlProgramHandle,
    projectionLocation: GlUniformLocation,
    viewLocation: GlUniformLocation,
    modelLocation: GlUniformLocation,
    idLocation: GlUniformLocation,
  ) {
    this.#gl = gl;
    this.#program = program;
    this.#projectionLocation = projectionLocation;
    this.#viewLocation = viewLocation;
    this.#modelLocation = modelLocation;
    this.#idLocation = idLocation;
  }

  /**
   * Compiles and links the particle id program on `gl` —
   * {@link IdPassProgram.create}'s contract with `"pick-particle-id"` in
   * the messages.
   */
  static create(gl: WebglContext): ParticleIdProgram {
    const program = createLinkedProgram(
      gl,
      "pick-particle-id",
      PARTICLE_VERTEX_SHADER_SOURCE,
      ID_FRAGMENT_SHADER_SOURCE,
    );
    try {
      return new ParticleIdProgram(
        gl,
        program,
        requireUniform(gl, program, "projection", "pick-particle-id"),
        requireUniform(gl, program, "view", "pick-particle-id"),
        requireUniform(gl, program, "model", "pick-particle-id"),
        requireUniform(gl, program, "pickId", "pick-particle-id"),
      );
    } catch (error: unknown) {
      gl.deleteProgram(program);
      throw error;
    }
  }

  /** Whether {@link ParticleIdProgram.dispose} has run. */
  get disposed(): boolean {
    return this.#disposed;
  }

  /** Makes this the current program. Call before any upload below. */
  use(): void {
    this.#gl.useProgram(this.#program);
  }

  /** Uploads the camera's projection. Column-major (§7b). */
  setProjection(matrix: Matrix4): void {
    uploadMatrix4(this.#gl, this.#projectionLocation, matrix);
  }

  /** Uploads the camera's view matrix. See {@link ParticleIdProgram.setProjection}. */
  setView(matrix: Matrix4): void {
    uploadMatrix4(this.#gl, this.#viewLocation, matrix);
  }

  /** Uploads one particle system's world matrix. */
  setModel(matrix: Matrix4): void {
    uploadMatrix4(this.#gl, this.#modelLocation, matrix);
  }

  /** Uploads one encoded id colour (`encodePickId`'s four floats). */
  setId(encoded: Float32Array): void {
    this.#gl.uniform4fv(this.#idLocation, encoded);
  }

  /** Deletes the GL program (§83). Idempotent; live context only. */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#gl.deleteProgram(this.#program);
  }
}

/**
 * The skinned id program (§54 + §71; RFC 0005 residue) — {@link SKINNING_GLSL}
 * spliced into {@link IdPassProgram}'s vertex product, plus the same flat
 * `pickId` fragment. A deformed silhouette writes the table index; a
 * bind-pose id would be a different picture (the §69 caster exclusion,
 * third application).
 *
 * Lives here, not in `gl-skinning.ts`: {@link registerPickingPipeline} is
 * what links this module, and importing the colour-pair module would pull
 * two unused programs into every picking bundle. Compiled lazily on the
 * service's **first skinned item**, never at registration or construction.
 */
const SKINNED_ID_VERTEX_SHADER_SOURCE = `#version 300 es
layout(location = 0) in vec3 position;
${SKINNING_GLSL}
uniform mat4 viewProjection;
uniform mat4 model;

void main() {
  gl_PointSize = 1.0;
  gl_Position = viewProjection * model * (skinMatrix() * vec4(position, 1.0));
}
`;

/**
 * The compiled id program for skinned items. It writes the pick id after the
 * skin matrix moves the vertex, so a posed mesh is picked where it is drawn.
 * Create it with {@link SkinnedIdProgram.create}. Call `dispose` to delete the
 * program.
 */
export class SkinnedIdProgram {
  readonly #gl: WebglContext;

  readonly #program: GlProgramHandle;

  readonly #viewProjectionLocation: GlUniformLocation;

  readonly #modelLocation: GlUniformLocation;

  readonly #jointMatricesLocation: GlUniformLocation;

  readonly #idLocation: GlUniformLocation;

  readonly #textures: JointPaletteTextures | null;
  #disposed = false;

  private constructor(
    gl: WebglContext,
    program: GlProgramHandle,
    viewProjectionLocation: GlUniformLocation,
    modelLocation: GlUniformLocation,
    jointMatricesLocation: GlUniformLocation,
    idLocation: GlUniformLocation,
    texture: boolean,
  ) {
    this.#gl = gl;
    this.#textures = texture ? new JointPaletteTextures(gl) : null;
    if (this.#textures) paletteStores.set(this, this.#textures);
    this.#program = program;
    this.#viewProjectionLocation = viewProjectionLocation;
    this.#modelLocation = modelLocation;
    this.#jointMatricesLocation = jointMatricesLocation;
    this.#idLocation = idLocation;
  }

  /**
   * Compiles and links the skinned id program on `gl` —
   * {@link IdPassProgram.create}'s contract with `"pick-skinned-id"` in
   * the messages.
   */
  static create(gl: WebglContext, texture = false): SkinnedIdProgram {
    const program = createLinkedProgram(
      gl,
      "pick-skinned-id",
      texture
        ? SKINNED_ID_VERTEX_SHADER_SOURCE.replace(
            SKINNING_GLSL,
            SKINNING_TEXTURE_GLSL,
          )
        : SKINNED_ID_VERTEX_SHADER_SOURCE,
      ID_FRAGMENT_SHADER_SOURCE,
    );
    try {
      return new SkinnedIdProgram(
        gl,
        program,
        requireUniform(gl, program, "viewProjection", "pick-skinned-id"),
        requireUniform(gl, program, "model", "pick-skinned-id"),
        requireUniform(
          gl,
          program,
          texture ? "jointTexture" : "jointMatrices[0]",
          "pick-skinned-id",
        ),
        requireUniform(gl, program, "pickId", "pick-skinned-id"),
        texture,
      );
    } catch (error: unknown) {
      gl.deleteProgram(program);
      throw error;
    }
  }

  /** Whether {@link SkinnedIdProgram.dispose} has run. */
  get disposed(): boolean {
    return this.#disposed;
  }

  /** Makes this the current program. Call before any upload below. */
  use(): void {
    this.#gl.useProgram(this.#program);
  }

  /** Uploads `projection * view` for the pass. Column-major (§7b). */
  setViewProjection(matrix: Matrix4): void {
    uploadMatrix4(this.#gl, this.#viewProjectionLocation, matrix);
  }

  /** Uploads one item's world matrix. */
  setModel(matrix: Matrix4): void {
    uploadMatrix4(this.#gl, this.#modelLocation, matrix);
  }

  /**
   * Uploads the item's joint palette — 16 floats per joint, straight from
   * the skeleton's own `Float32Array`. Uploading fewer matrices than the
   * declared `MAX_SKINNING_JOINTS` leaves the dead tail untouched, which
   * is legal GL (`SkinnedUnlitProgram.setJointMatrices`'s contract).
   */
  setJointMatrices(palette: Float32Array): boolean {
    if (this.#textures) {
      this.#gl.uniform1i(this.#jointMatricesLocation, JOINT_TEXTURE_UNIT);
      return this.#textures.upload(palette);
    }
    this.#gl.uniformMatrix4fv(this.#jointMatricesLocation, false, palette);
    return true;
  }

  /** Uploads one encoded id colour (`encodePickId`'s four floats). */
  setId(encoded: Float32Array): void {
    this.#gl.uniform4fv(this.#idLocation, encoded);
  }

  /** Deletes the GL program (§83). Idempotent; live context only. */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#textures?.dispose();
    this.#gl.deleteProgram(this.#program);
  }
}

/** What one successful {@link WebglPickingService.update} leaves behind. */
interface PassState {
  /** Snapshot once on first read so later updates cannot change pending results. */
  ids?: readonly string[];

  /** The `Viewport` object the pass drew — `pick` refuses any other (§85). */
  readonly viewport: PickView;
  /** The resolved rectangle NDC maps into. */
  readonly rect: PixelRect;
  /** The framebuffer the ids were drawn into. */
  readonly record: RenderTargetRecord;
  /** This pass's update ordinal — `PickResult.frame`. */
  readonly frame: number;
  /**
   * The context and geometry cache the pass drew with — the **era witness**:
   * a §61 loss keeps the context *object* but kills every handle, and the
   * renderer answers by building new caches, so `pick` compares this against
   * the host's current cache and refuses (`CONTEXT_LOST`) on mismatch rather
   * than reading a framebuffer that no longer exists.
   */
  readonly era: GeometryCache;
  readonly gl: WebglContext;
}

/**
 * The optional read-back entry points, narrowed once by `pick` and handed to
 * the fenced reader as values — presence is the capability (§62), checked in
 * exactly one place.
 */
interface FenceReadEntryPoints {
  readonly readPixels: NonNullable<WebglContext["readPixels"]>;
  readonly fenceSync: NonNullable<WebglContext["fenceSync"]>;
  readonly clientWaitSync: NonNullable<WebglContext["clientWaitSync"]>;
  readonly deleteSync: NonNullable<WebglContext["deleteSync"]>;
  readonly getBufferSubData: NonNullable<WebglContext["getBufferSubData"]>;
}

/** Scratch shared by every service — consumed within one call (plan D7). */
const passItems: RenderItem[] = [];
const passViewItems: RenderItem[] = [];
const passViewProjection = new Matrix4(),
  passProjection = new Matrix4();
const passFrustum = new Frustum();
const idScratch = new Float32Array(4);
const rectScratch: PixelRect = { x: 0, y: 0, width: 0, height: 0 };

interface DrawPassState {
  colorWrite: boolean;
  depthTest: boolean;
  depthFunc: number;
  face: number;
  depthWrite: boolean;
  stencilOn: boolean;
  stencilTouched: boolean;
  sampledMask: boolean;
  scissored: boolean;
}

const drawPassStateScratch: DrawPassState = {
  colorWrite: true,
  depthTest: true,
  depthFunc: GL.LEQUAL,
  face: 0,
  depthWrite: true,
  stencilOn: false,
  stencilTouched: false,
  sampledMask: false,
  scissored: false,
};

/**
 * One tick of the fence poll — a macrotask where the host has `setTimeout`
 * (browsers, workers, Node), a microtask where it does not, so the poll loop
 * still terminates on an exotic host instead of never running.
 */
export function nextPoll(): Promise<void> {
  const host = globalThis as {
    setTimeout?: (callback: () => void, delay: number) => unknown;
  };
  const schedule = host.setTimeout;
  if (typeof schedule === "function") {
    return new Promise((resolve) => {
      schedule(resolve, 0);
    });
  }
  return Promise.resolve();
}

/** The lifecycle refusal code `NullRenderer` and `Application` use (§83, §89). */
const LIFECYCLE_ERROR_CODE = "INVALID_APPLICATION_STATE";

/**
 * `@fourjs/render`'s `PickingService`, executed on the WebGL 2 backend — see
 * the module header for the pass, the interface for the contract. Built by
 * `WebglRenderer.createPickingService()` once {@link registerPickingPipeline}
 * has run; one service per call, each with its own id buffer.
 */
export class WebglPickingService implements PickingService {
  readonly #host: PickingRendererHost;

  /** The offscreen id buffer; created on the first pass, resized with the surface. */
  #target: RenderTarget | null = null;

  /** Whether `#target` carries §67 stencil bits. */
  #targetStencil = false;

  #program: IdPassProgram | null = null;

  /** Latched per era, `#acquireSkinnedPrograms`'s discipline. */
  #programFailed = false;

  /** The cache era `#program` was compiled in. */
  #programEra: GeometryCache | null = null;

  /**
   * The instanced particle id program — compiled on the first particle
   * item of an era, never at construction. `null` until then.
   */
  #particleProgram: ParticleIdProgram | null = null;

  /** Latched per era, same discipline as `#programFailed`. */
  #particleProgramFailed = false;

  /**
   * The skinned id program — compiled on the first skinned item of an
   * era, never at construction. `null` until then.
   */
  #skinnedProgram: SkinnedIdProgram | null = null;
  #largeRigProgram: SkinnedIdProgram | null = null;
  #largeRigFailed = false;

  /** Latched per era, same discipline as `#programFailed`. */
  #skinnedProgramFailed = false;

  /** The last successful pass, or `null` — what `pick` reads. */
  #pass: PassState | null = null;

  /** The §33 candidate table: texel value `i + 1` resolves to `ids[i]`. */
  readonly #ids: string[] = [];

  /** Traversal-order join key — see `collectPickCandidatesStamped`. */
  readonly #indexByMatrix = new Map<Matrix4, number>();

  /** Monotonic pass stamp so `#indexByMatrix` is overwritten in place without per-pass `.clear()`. */
  #passSerial = 0;

  #updateCount = 0;

  #disposed = false;

  constructor(host: PickingRendererHost) {
    this.#host = host;
  }

  /** Whether {@link WebglPickingService.dispose} has run. */
  get disposed(): boolean {
    return this.#disposed;
  }

  update(root: PickRoot, view: PickView): void {
    if (this.#disposed) {
      throw new FourError(
        LIFECYCLE_ERROR_CODE,
        "PickingService.update() was called on a disposed service; " +
          "disposal is terminal (§83).",
        { context: { method: "update", disposed: true } },
      );
    }

    const host = this.#host;
    const surfaceWidth = host.surfaceWidth();
    const surfaceHeight = host.surfaceHeight();
    const rect = resolvePickViewport(
      view,
      surfaceWidth,
      surfaceHeight,
      rectScratch,
    );

    // Invalidate before rebuilding the id table. Even a failed update can
    // change which nodes the previous buffer's pixels would identify.
    this.#pass = null;
    if (
      this.#passSerial >= 0x1fffffff ||
      this.#indexByMatrix.size > this.#ids.length * 2 + 1024
    ) {
      this.#indexByMatrix.clear();
      this.#passSerial = 0;
    }
    this.#passSerial += 1;
    const passOffset = this.#passSerial * 0x1000000;
    collectPickCandidatesStamped(
      root,
      this.#ids,
      this.#indexByMatrix,
      passOffset,
    );
    assertEncodableCandidateCount(this.#ids.length);

    // §61 from here on: a context that is down skips the pass — never a
    // throw — and drops the previous pass, because `pick` answering from a
    // buffer older than the caller's newest `update` would be a stale
    // `undefined` indistinguishable from "nothing there".
    const gl = host.context();
    const geometries = host.geometries();
    const renderTargets = host.renderTargets();
    if (
      gl === null ||
      geometries === null ||
      renderTargets === null ||
      host.contextLost()
    ) {
      return;
    }

    const program = this.#acquireProgram(gl, geometries);
    if (program === null) {
      return;
    }

    // The frame's list, in the frame's order (§66) — and the O(1) per-frame
    // stencil decision (WP-R1.3's move, on a target option instead of a
    // pipeline format): mask draws sort first, so the first item says whether
    // this pass needs §67 bit planes at all.
    const items = buildRenderList(root, passItems);
    const needStencil = items.length > 0 && items[0].clip?.maskPass === true;

    // The id buffer, sized to the drawing buffer so the NDC→pixel mapping is
    // the on-screen view's exactly. A stencil-ness change is a reallocation
    // (the attachment format is a construction option); a plain resize rides
    // the target's own version bump.
    let target = this.#target;
    if (target === null || this.#targetStencil !== needStencil) {
      target?.dispose();
      target = new RenderTarget({
        width: surfaceWidth,
        height: surfaceHeight,
        stencil: needStencil,
      });
      this.#target = target;
      this.#targetStencil = needStencil;
    } else if (
      target.width !== surfaceWidth ||
      target.height !== surfaceHeight
    ) {
      target.resize(surfaceWidth, surfaceHeight);
    }
    const record = renderTargets.acquire(target);
    if (record === null) {
      // An incomplete framebuffer or a refused allocation skips the pass
      // (§61), exactly as the frame renderer skips an off-screen frame.
      return;
    }

    // The view's own projection and cull, so the id picture keeps the frame
    // picture's item set (R-8's derivation, frustum included).
    const camera = view.camera;
    camera.updateViewMatrix();
    const reversed = !!host.clipControl?.();
    passViewProjection
      .copy(glProjection(camera, passProjection, reversed))
      .multiply(camera.viewMatrix);
    passFrustum.setFromViewProjection(
      passViewProjection,
      reversed ? "reversed-zero-to-one" : "negative-one-to-one",
    );
    const viewItems = buildViewRenderList(items, view, passViewItems, {
      frustum: passFrustum,
      pixels: rect,
    });

    this.#updateCount += 1;
    this.#drawPass(
      gl,
      geometries,
      host.particleBatches(),
      program,
      record,
      rect,
      viewItems,
      view,
      passOffset,
    );

    if (
      this.#largeRigProgram &&
      !host.contextLost() &&
      host.geometries() === geometries
    )
      paletteStores.get(this.#largeRigProgram)?.finishPass();

    this.#pass = {
      viewport: view,
      rect: { ...rect },
      record,
      frame: this.#updateCount,
      era: geometries,
      gl,
    };
  }

  /** Read one normalized point against the frame that started the read. */
  async pick(request: PickRequest): Promise<PickResult> {
    const { pixels, ids, frame } = await this.#readPick(request);
    const value = decodePickId(pixels);
    return {
      nodeId: value === 0 || value > ids.length ? undefined : ids[value - 1],
      frame,
    };
  }

  /** Read a viewport-local rectangle with a single GPU transfer. */
  async pickRegion(request: PickRegionRequest): Promise<PickRegionResult> {
    const { pixels, ids, frame } = await this.#readPick(request);
    return { nodeIds: decodePickRegion(pixels, ids), frame };
  }

  async #readPick(request: PickRequest | PickRegionRequest) {
    if (this.#disposed) {
      throw new FourError(
        LIFECYCLE_ERROR_CODE,
        "PickingService.pick() was called on a disposed service; disposal " +
          "is terminal (§83).",
        { context: { method: "pick", disposed: true } },
      );
    }
    const pass = requirePickPass(
      this.#pass,
      request.viewport,
      this.#updateCount > 0,
    );
    const region = resolvePickRegion(request, pass.rect);
    const ids = (pass.ids ??= this.#ids.slice());

    const host = this.#host;
    const gl = host.context();
    if (host.disposed() || gl === null) {
      throw new FourError(
        LIFECYCLE_ERROR_CODE,
        "§71: the renderer behind this picking service has been disposed " +
          "(§83).",
        { context: { rendererDisposed: true } },
      );
    }
    if (
      host.contextLost() ||
      host.geometries() !== pass.era ||
      gl !== pass.gl
    ) {
      throw new FourError(
        "CONTEXT_LOST",
        "§71: the id buffer did not survive a context loss — render and " +
          "update() again, then pick (§61).",
        { context: { contextLost: host.contextLost() } },
      );
    }
    const readPixels = gl.readPixels;
    if (readPixels === undefined) {
      throw new FourError(
        "UNSUPPORTED_GPU_FEATURE",
        "§71: this context has no readPixels entry point, so an id buffer " +
          "cannot be read back (§62).",
        { context: { entryPoint: "readPixels" } },
      );
    }

    const { x: px, y: py, width, height } = region;
    const texel = new Uint8Array(width * height * 4);
    // The fence group is narrowed here, once, and handed in as values — so
    // the fenced reader carries no second presence check no caller could
    // fail (the recorded defensive-branch rule).
    const fenceSync = gl.fenceSync;
    const clientWaitSync = gl.clientWaitSync;
    const deleteSync = gl.deleteSync;
    const getBufferSubData = gl.getBufferSubData;
    // If buffer or fence creation fails, read synchronously before yielding.
    // An intervening update could otherwise overwrite this frame's target.
    const fallback = () => {
      gl.bindFramebuffer(GL.FRAMEBUFFER, pass.record.framebuffer);
      try {
        readPixels.call(
          gl,
          px,
          py,
          width,
          height,
          GL.RGBA,
          GL.UNSIGNED_BYTE,
          texel,
        );
      } finally {
        gl.bindFramebuffer(GL.FRAMEBUFFER, null);
      }
    };
    if (
      fenceSync !== undefined &&
      clientWaitSync !== undefined &&
      deleteSync !== undefined &&
      getBufferSubData !== undefined
    ) {
      await this.#readPixelsFenced(
        gl,
        { readPixels, fenceSync, clientWaitSync, deleteSync, getBufferSubData },
        pass,
        region,
        texel,
        fallback,
      );
    } else fallback();
    return { pixels: texel, ids, frame: pass.frame };
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    const host = this.#host;
    const live =
      !host.disposed() && !host.contextLost() && host.geometries() !== null;
    // The program belongs to the era it compiled in; deleting a handle from a
    // dead era would be a GL call against a lost context (§61).
    if (
      this.#program !== null &&
      live &&
      host.geometries() === this.#programEra
    ) {
      this.#program.dispose();
    }
    this.#program = null;
    if (
      this.#particleProgram !== null &&
      live &&
      host.geometries() === this.#programEra
    ) {
      this.#particleProgram.dispose();
    }
    this.#particleProgram = null;
    if (live && host.geometries() === this.#programEra) {
      this.#skinnedProgram?.dispose();
      this.#largeRigProgram?.dispose();
    }
    this.#skinnedProgram = null;
    this.#largeRigProgram = null;
    // Disposing the target bumps its version; asking the cache for it once
    // more is what makes the cache destroy the framebuffer *now* rather than
    // holding it until renderer disposal (the caches' documented lazy
    // eviction, driven deliberately).
    const target = this.#target;
    if (target !== null) {
      target.dispose();
      const targets = live ? host.renderTargets() : null;
      if (targets !== null) {
        targets.acquire(target);
      }
    }
    this.#target = null;
    this.#pass = null;
    this.#ids.length = 0;
    this.#indexByMatrix.clear();
    this.#passSerial = 0;
  }

  /** The compiled id program for this era, or `null` — the skinning latch. */
  #acquireProgram(gl: WebglContext, era: GeometryCache): IdPassProgram | null {
    if (this.#programEra !== era) {
      // A new era means the old handles died with the old context (§61):
      // drop, never delete, and let a driver that refused last era be asked
      // once more on the new one.
      this.#program = null;
      this.#programFailed = false;
      this.#particleProgram = null;
      this.#particleProgramFailed = false;
      this.#skinnedProgram = null;
      this.#largeRigProgram = null;
      this.#skinnedProgramFailed = false;
      this.#largeRigFailed = false;
      this.#programEra = era;
    }
    if (this.#program !== null) {
      return this.#program;
    }
    if (this.#programFailed) {
      return null;
    }
    try {
      this.#program = IdPassProgram.create(gl);
      return this.#program;
    } catch (error: unknown) {
      this.#programFailed = true;
      if (DEV) {
        devWarnOnce(
          "webgl-picking-compile-failed",
          "§71: the picking id program failed to compile on this context; " +
            `picking passes are skipped (§61, §89). ${String(error)}`,
        );
      }
      return null;
    }
  }

  /**
   * The compiled particle id program for this era, or `null`. Compiled on
   * the first particle item, never at construction — a scene that registers
   * picking and never submits a particle system issues the mesh id program
   * only.
   */
  #acquireParticleProgram(gl: WebglContext): ParticleIdProgram | null {
    if (this.#particleProgram !== null) {
      return this.#particleProgram;
    }
    if (this.#particleProgramFailed) {
      return null;
    }
    try {
      this.#particleProgram = ParticleIdProgram.create(gl);
      return this.#particleProgram;
    } catch (error: unknown) {
      this.#particleProgramFailed = true;
      if (DEV) {
        devWarnOnce(
          "webgl-picking-particle-compile-failed",
          "§71: the particle picking id program failed to compile on this " +
            "context; particle id draws are skipped (§61, §89). " +
            `${String(error)}`,
        );
      }
      return null;
    }
  }

  /**
   * The compiled skinned id program for this era, or `null`. Compiled on
   * the first skinned item, never at construction — a scene that registers
   * picking and never submits a skinned mesh issues the mesh id program
   * only, and never links `gl-skinning.ts`.
   */
  #acquireSkinnedProgram(
    gl: WebglContext,
    large: boolean,
  ): SkinnedIdProgram | null {
    const cached = large ? this.#largeRigProgram : this.#skinnedProgram;
    if (cached) return cached;
    if (large ? this.#largeRigFailed : this.#skinnedProgramFailed) return null;
    try {
      const program = SkinnedIdProgram.create(gl, large);
      if (large) this.#largeRigProgram = program;
      else this.#skinnedProgram = program;
      return program;
    } catch (error: unknown) {
      if (large) this.#largeRigFailed = true;
      else this.#skinnedProgramFailed = true;
      if (DEV) {
        devWarnOnce(
          "webgl-picking-skinned-compile-failed",
          "§71: the skinned picking id program failed to compile on this " +
            "context; skinned id draws are skipped (§61, §89). " +
            `${String(error)}`,
        );
      }
      return null;
    }
  }

  /**
   * Draws one id pass. Starts from — and, in its `finally`, returns GL to —
   * the renderer's between-frames baseline (blend off, depth test on, writes
   * on, stencil off with all-bits masks), which is what keeps the next
   * frame's transcript byte-identical (the F13 envelope, for a pass that runs
   * *between* frames).
   */
  #drawPass(
    gl: WebglContext,
    geometries: GeometryCache,
    particleBatches: ParticleBatchCache | null,
    program: IdPassProgram,
    record: RenderTargetRecord,
    rect: PixelRect,
    viewItems: readonly RenderItem[],
    view: PickView,
    passOffset: number,
  ): void {
    const state = drawPassStateScratch;
    state.colorWrite = true;
    state.depthTest = true;
    state.depthFunc = GL.LEQUAL;
    state.face = 0;
    state.depthWrite = true;
    state.stencilOn = false;
    state.stencilTouched = false;
    state.sampledMask = false;
    state.scissored = false;
    const polygonOffset = new GlPolygonOffset();
    const extension = this.#host.clipControl?.();
    const reversed = !!extension;
    const viewMirrored = isViewMirrored(
      view.camera.projectionMatrix,
      view.camera.viewMatrix,
    );
    try {
      setClipControl(extension, true);
      gl.bindFramebuffer(GL.FRAMEBUFFER, record.framebuffer);
      gl.viewport(rect.x, rect.y, rect.width, rect.height);
      gl.scissor(rect.x, rect.y, rect.width, rect.height);
      // Clear to id 0 — "nothing" — plus the depth every view owes and, on a
      // stencil-carrying target, clean bit planes (§67's leak rule).
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(extension ? 0 : 1);
      let mask = GL.COLOR_BUFFER_BIT | GL.DEPTH_BUFFER_BIT;
      if (record.stencil) {
        mask |= GL.STENCIL_BUFFER_BIT;
      }
      gl.clear(mask);

      program.use();
      program.setViewProjection(passViewProjection);

      this.#drawItems(
        gl,
        geometries,
        particleBatches,
        program,
        polygonOffset,
        rect,
        viewItems,
        view,
        passOffset,
        reversed,
        viewMirrored,
        state,
      );
      gl.bindVertexArray(null);
    } finally {
      if (extension) {
        setClipControl(extension, false);
        gl.clearDepth(1);
      }
      if (state.scissored) gl.scissor(rect.x, rect.y, rect.width, rect.height);
      applyGlFace(gl, state.face, 0);
      if (state.sampledMask) gl.bindTexture(GL.TEXTURE_2D, null);
      // Back to the baseline, issuing a call only for what moved.
      if (!state.colorWrite) {
        gl.colorMask(true, true, true, true);
      }
      if (!state.depthWrite) {
        gl.depthMask(true);
      }
      polygonOffset.apply(gl);
      if (state.depthFunc !== GL.LEQUAL) gl.depthFunc(GL.LEQUAL);
      if (!state.depthTest) {
        gl.enable(GL.DEPTH_TEST);
      }
      if (state.stencilOn) {
        gl.disable(GL.STENCIL_TEST);
      }
      if (state.stencilTouched) {
        gl.stencilFunc(GL.ALWAYS, 0, STENCIL_ALL_BITS);
        gl.stencilOp(GL.KEEP, GL.KEEP, GL.KEEP);
        gl.stencilMask(STENCIL_ALL_BITS);
      }
      gl.bindFramebuffer(GL.FRAMEBUFFER, null);
    }
  }

  /** Inner draw loop extracted outside `try/finally` so JIT compilers optimize it cleanly. */
  #drawItems(
    gl: WebglContext,
    geometries: GeometryCache,
    particleBatches: ParticleBatchCache | null,
    program: IdPassProgram,
    polygonOffset: GlPolygonOffset,
    rect: PixelRect,
    viewItems: readonly RenderItem[],
    view: PickView,
    passOffset: number,
    reversed: boolean,
    viewMirrored: boolean,
    state: DrawPassState,
  ): void {
    const indexByMatrix = this.#indexByMatrix;
    let colorWrite = true;
    let depthTest = true;
    let depthFunc: number = GL.LEQUAL;
    let face = 0;
    let depthWrite = true;
    let stencilOn = false;
    let stencilTouched = false;
    let appliedClip: RenderItemClip | null = null;
    let activeKind: "id" | "particles" | SkinnedIdProgram = "id";
    let sampledMask = false;
    let scissored = false;
    let cutoutActive = program.cutout.active;

    // Cached resolved material state for consecutive plain draws sharing one material.
    let lastPlainMaterial: object | null = null;
    let lastPlainSideCode = 1;

    const len = viewItems.length;
    for (let index = 0; index < len; index += 1) {
      const item = viewItems[index];
      const kind = item.kind;

      // Fast path for ordinary unlit/lit/sprite/node surfaces without clip,
      // scissor, depthMode, colorSide, sub-range draw, or active cutout state.
      if (
        (kind === "unlit" ||
          kind === "lit" ||
          kind === "sprite" ||
          kind === "node") &&
        item.clip == null &&
        item.scissor == null &&
        item.depthMode == null &&
        item.colorSide === undefined &&
        item.drawStart === undefined &&
        item.drawCount === undefined &&
        activeKind === "id" &&
        appliedClip === null &&
        !scissored &&
        !cutoutActive
      ) {
        const raw = indexByMatrix.get(
          item.sourceWorldMatrix ?? item.worldMatrix,
        );
        if (raw === undefined || raw < passOffset) {
          continue;
        }
        const geometry = geometries.acquire(item.geometry);
        if (geometry === null) {
          continue;
        }

        const mat = item.material as
          | {
              side?: "front" | "back" | "double";
              colorWrite?: boolean;
              depthTest?: boolean;
              depthWrite?: boolean;
              depthFunc?: keyof typeof GL_COMPARES;
              polygonOffset?: {
                readonly factor: number;
                readonly units: number;
              };
            }
          | undefined;
        if (mat !== lastPlainMaterial) {
          lastPlainMaterial = mat ?? null;
          const side = mat?.side ?? "front";
          lastPlainSideCode = side === "double" ? 0 : side === "front" ? 1 : 2;
          const wantColor = mat?.colorWrite !== false;
          const wantDepthTest = mat?.depthTest !== false;
          const wantDepthWrite = mat?.depthWrite !== false;
          polygonOffset.apply(gl, mat?.polygonOffset, reversed);
          const compare = glDepthFunc(
            GL_COMPARES[mat?.depthFunc ?? "lequal"],
            reversed,
          );
          if (compare !== depthFunc) {
            gl.depthFunc(compare);
            depthFunc = compare;
          }
          if (wantColor !== colorWrite) {
            gl.colorMask(wantColor, wantColor, wantColor, wantColor);
            colorWrite = wantColor;
          }
          if (wantDepthTest !== depthTest) {
            if (wantDepthTest) gl.enable(GL.DEPTH_TEST);
            else gl.disable(GL.DEPTH_TEST);
            depthTest = wantDepthTest;
          }
          if (wantDepthWrite !== depthWrite) {
            gl.depthMask(wantDepthWrite);
            depthWrite = wantDepthWrite;
          }
        }

        let nextFace = 0;
        if (kind !== "sprite" && geometry.mode === GL.TRIANGLES) {
          const e = item.worldMatrix.elements;
          let det: number;
          if (
            e[1] === 0 &&
            e[2] === 0 &&
            e[4] === 0 &&
            e[6] === 0 &&
            e[8] === 0 &&
            e[9] === 0
          ) {
            det = e[0] * e[5] * e[10];
          } else {
            det =
              e[0] * (e[5] * e[10] - e[9] * e[6]) -
              e[4] * (e[1] * e[10] - e[9] * e[2]) +
              e[8] * (e[1] * e[6] - e[5] * e[2]);
          }
          nextFace = (det < 0 !== viewMirrored ? 3 : 0) + lastPlainSideCode;
        }
        if (nextFace !== face) {
          face = applyGlFace(gl, face, nextFace);
        }

        const value = raw - passOffset + 1;
        idScratch[0] = (value & 0xff) / 255;
        idScratch[1] = ((value >>> 8) & 0xff) / 255;
        idScratch[2] = ((value >>> 16) & 0xff) / 255;
        idScratch[3] = ((value >>> 24) & 0xff) / 255;
        program.setId(idScratch);
        program.setModel(item.worldMatrix);
        gl.bindVertexArray(geometry.vertexArray);
        if (geometry.indexType === null) {
          gl.drawArrays(geometry.mode, 0, geometry.count);
        } else {
          gl.drawElements(geometry.mode, geometry.count, geometry.indexType, 0);
        }
        continue;
      }

      lastPlainMaterial = null;
      const isSkinnedItem = kind === "skinned-unlit" || kind === "skinned-lit";
      const isParticleItem = kind === "particles";
      if (isParticleItem && item.count === 0) {
        continue;
      }

      const clip = item.clip ?? null;
      const maskPass = clip !== null && clip.maskPass;

      let tableIndex = 0;
      if (!maskPass) {
        const joined = indexByMatrix.get(
          item.sourceWorldMatrix ?? item.worldMatrix,
        );
        if (joined === undefined || joined < passOffset) {
          continue;
        }
        tableIndex = joined - passOffset;
      }
      const geometry = geometries.acquire(item.geometry);
      if (geometry === null) {
        continue;
      }

      let particleBatch = null;
      let particleProgram: ParticleIdProgram | null = null;
      const batches = particleBatches;
      if (isParticleItem) {
        if (batches === null) {
          continue;
        }
        particleBatch = batches.acquire(item, geometry.positionBuffer);
        if (particleBatch === null) {
          continue;
        }
        particleProgram = this.#acquireParticleProgram(gl);
        if (particleProgram === null) {
          continue;
        }
      }

      let skinnedProgram: SkinnedIdProgram | null = null;
      if (isSkinnedItem) {
        const large = item.jointCount > MAX_SKINNING_JOINTS;
        if (large && (!item.paletteTexture || !gl.texSubImage2D)) continue;
        skinnedProgram = this.#acquireSkinnedProgram(gl, large);
        if (skinnedProgram === null) {
          continue;
        }
      }

      if (item.scissor || scissored) {
        const cut = item.scissor ? intersectScissor(rect, item.scissor) : rect;
        gl.scissor(cut.x, cut.y, cut.width, cut.height);
        scissored = !!item.scissor;
      }
      if (clip !== appliedClip) {
        if (clip === null) {
          gl.disable(GL.STENCIL_TEST);
          stencilOn = false;
        } else {
          if (!stencilOn) {
            gl.enable(GL.STENCIL_TEST);
            stencilOn = true;
          }
          const stencil = clip.stencil;
          gl.stencilFunc(
            GL_COMPARES[stencil.func],
            stencil.ref,
            stencil.readMask,
          );
          gl.stencilOp(
            GL_STENCIL_OPS[stencil.failOp],
            GL_STENCIL_OPS[stencil.depthFailOp],
            GL_STENCIL_OPS[stencil.passOp],
          );
          gl.stencilMask(stencil.writeMask);
          stencilTouched = true;
        }
        appliedClip = clip;
      }

      let wantColor: boolean;
      let wantDepthTest: boolean;
      let wantDepthWrite: boolean;
      if (isParticleItem) {
        wantColor = !maskPass;
        wantDepthTest = !maskPass;
        wantDepthWrite = !maskPass;
      } else {
        const material = item.material;
        wantColor = maskPass ? false : material?.colorWrite !== false;
        wantDepthTest =
          maskPass || item.depthMode ? false : material?.depthTest !== false;
        wantDepthWrite =
          maskPass || item.depthMode ? false : material?.depthWrite !== false;
      }
      face = applyGlFace(gl, face, renderItemFace(item, viewMirrored));
      polygonOffset.apply(
        gl,
        maskPass ? undefined : item.material?.polygonOffset,
        reversed,
      );
      const compare = glDepthFunc(
        GL_COMPARES[item.material?.depthFunc ?? "lequal"],
        reversed,
      );
      if (compare !== depthFunc) {
        gl.depthFunc(compare);
        depthFunc = compare;
      }
      if (wantColor !== colorWrite) {
        gl.colorMask(wantColor, wantColor, wantColor, wantColor);
        colorWrite = wantColor;
      }
      if (wantDepthTest !== depthTest) {
        if (wantDepthTest) {
          gl.enable(GL.DEPTH_TEST);
        } else {
          gl.disable(GL.DEPTH_TEST);
        }
        depthTest = wantDepthTest;
      }
      if (wantDepthWrite !== depthWrite) {
        gl.depthMask(wantDepthWrite);
        depthWrite = wantDepthWrite;
      }

      if (isParticleItem) {
        if (
          particleProgram === null ||
          particleBatch === null ||
          batches === null
        ) {
          continue;
        }
        if (activeKind !== "particles") {
          particleProgram.use();
          const camera = view.camera;
          particleProgram.setProjection(
            glProjection(camera, passProjection, reversed),
          );
          particleProgram.setView(camera.viewMatrix);
          activeKind = "particles";
        }
        if (!maskPass) {
          encodePickId(tableIndex, idScratch);
          particleProgram.setId(idScratch);
        }
        particleProgram.setModel(item.worldMatrix);
        batches.upload(particleBatch, item);
        gl.bindVertexArray(particleBatch.vertexArray);
        (gl as ParticleGlContext).drawArraysInstanced(
          geometry.mode,
          0,
          geometry.count,
          item.count,
        );
        continue;
      }

      if (isSkinnedItem) {
        if (!skinnedProgram) continue;
        if (activeKind !== skinnedProgram) {
          skinnedProgram.use();
          skinnedProgram.setViewProjection(passViewProjection);
          activeKind = skinnedProgram;
        }
        if (!maskPass) {
          encodePickId(tableIndex, idScratch);
          skinnedProgram.setId(idScratch);
        }
        skinnedProgram.setModel(item.worldMatrix);
        if (!skinnedProgram.setJointMatrices(item.jointMatrices)) continue;
        gl.bindVertexArray(geometry.vertexArray);
        drawGeometryRange(gl, geometry, item);
        continue;
      }

      if (activeKind !== "id") {
        program.use();
        program.setViewProjection(passViewProjection);
        activeKind = "id";
      }
      const material = item.kind === "standard" ? item.material : null;
      const cutoff = material?.alphaCutoff ?? null;
      const factor =
        material === null ? 1 : material.baseColor[3] * (material.opacity ?? 1);
      const texture =
        cutoff !== null && material?.map != null
          ? (this.#host.cutoutTexture?.(material.map) ?? null)
          : null;
      const vertexColors =
        (material?.vertexColors === true ||
          item.geometry.instanceTinted === true) &&
        geometry.colorBuffer !== null;
      if (
        !vertexColors &&
        texture === null &&
        cutoff !== null &&
        factor < cutoff
      )
        continue;
      if (texture !== null) {
        gl.activeTexture(GL.TEXTURE0);
        gl.bindTexture(GL.TEXTURE_2D, texture);
        sampledMask = true;
      }
      const effectiveCutoff = texture !== null || vertexColors ? cutoff : null;
      if (effectiveCutoff !== null || cutoutActive) {
        program.cutout.set(
          factor,
          effectiveCutoff,
          material?.textureTransformRows,
          texture !== null,
          vertexColors,
        );
        cutoutActive = effectiveCutoff !== null;
      }
      if (!maskPass) {
        encodePickId(tableIndex, idScratch);
        program.setId(idScratch);
      }
      program.setModel(item.worldMatrix);
      gl.bindVertexArray(geometry.vertexArray);
      drawGeometryRange(gl, geometry, item);
    }

    state.colorWrite = colorWrite;
    state.depthTest = depthTest;
    state.depthFunc = depthFunc;
    state.face = face;
    state.depthWrite = depthWrite;
    state.stencilOn = stencilOn;
    state.stencilTouched = stencilTouched;
    state.sampledMask = sampledMask;
    state.scissored = scissored;
  }

  /**
   * The non-stalling read: one rectangle into a `PIXEL_PACK_BUFFER`, a fence,
   * a non-blocking poll, one copy back (RFC 0005 §4). Calls the
   * stalling fallback where GL refuses the buffer or the
   * fence; throws `CONTEXT_LOST` where the wait itself fails or the context
   * goes down mid-poll.
   */
  async #readPixelsFenced(
    gl: WebglContext,
    entry: FenceReadEntryPoints,
    pass: PassState,
    { x: px, y: py, width, height }: PixelRect,
    texel: Uint8Array,
    fallback: () => void,
  ): Promise<void> {
    const {
      readPixels,
      fenceSync,
      clientWaitSync,
      deleteSync,
      getBufferSubData,
    } = entry;
    const buffer = gl.createBuffer();
    if (buffer === null) {
      return fallback();
    }
    try {
      gl.bindFramebuffer(GL.FRAMEBUFFER, pass.record.framebuffer);
      try {
        gl.bindBuffer(PICKING_GL.PIXEL_PACK_BUFFER, buffer);
        gl.bufferData(
          PICKING_GL.PIXEL_PACK_BUFFER,
          texel,
          PICKING_GL.STREAM_READ,
        );
        // Destination 0: a byte offset into the bound pack buffer — the
        // non-stalling overload.
        readPixels.call(
          gl,
          px,
          py,
          width,
          height,
          GL.RGBA,
          GL.UNSIGNED_BYTE,
          0,
        );
      } finally {
        gl.bindBuffer(PICKING_GL.PIXEL_PACK_BUFFER, null);
        gl.bindFramebuffer(GL.FRAMEBUFFER, null);
      }
      const sync = fenceSync.call(gl, PICKING_GL.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (sync === null) {
        return fallback();
      }
      try {
        // Flush with the first wait so the fence is reachable, then poll
        // plain — `timeout` stays 0 throughout, because a blocking client
        // wait would be the stall this path exists to avoid.
        let flags: number = PICKING_GL.SYNC_FLUSH_COMMANDS_BIT;
        for (;;) {
          const status = clientWaitSync.call(gl, sync, flags, 0);
          if (
            status === PICKING_GL.ALREADY_SIGNALED ||
            status === PICKING_GL.CONDITION_SATISFIED
          ) {
            break;
          }
          if (status === PICKING_GL.WAIT_FAILED) {
            throw new FourError(
              "CONTEXT_LOST",
              "§71: clientWaitSync reported WAIT_FAILED while polling the " +
                "id read-back — the context is most likely lost (§61).",
              { context: { status } },
            );
          }
          flags = 0;
          await nextPoll();
          if (this.#disposed) {
            throw new FourError(
              LIFECYCLE_ERROR_CODE,
              "§71: the picking service was disposed while a pick was in " +
                "flight (§83).",
              { context: { method: "pick", disposed: true } },
            );
          }
          if (this.#host.contextLost()) {
            throw new FourError(
              "CONTEXT_LOST",
              "§71: the context was lost while a pick was in flight — the " +
                "id buffer is gone (§61).",
              { context: { contextLost: true } },
            );
          }
        }
      } finally {
        deleteSync.call(gl, sync);
      }
      gl.bindBuffer(PICKING_GL.PIXEL_PACK_BUFFER, buffer);
      try {
        getBufferSubData.call(gl, PICKING_GL.PIXEL_PACK_BUFFER, 0, texel);
      } finally {
        gl.bindBuffer(PICKING_GL.PIXEL_PACK_BUFFER, null);
      }
    } finally {
      gl.deleteBuffer(buffer);
    }
  }
}

/**
 * Opts this process's `WebglRenderer`s into §71's `"gpu"` picking tier
 * (RFC 0005).
 *
 * ```ts
 * import { registerPickingPipeline } from "@fourjs/render-webgl";
 * registerPickingPipeline();           // once, at application setup
 * const picking = renderer.createPickingService();
 * ```
 *
 * Calling it is what links this module — the id program, its GLSL, the
 * service, and the fence read-back — into the bundle; a build that never
 * calls it carries none of it (grep-proven in the packet's A/B). The id
 * program still compiles **lazily, on each service's first pass**, never here
 * and never at `createPickingService()`, so registration and creation alone
 * change no GL transcript. Idempotent; calling it twice re-installs the same
 * factory.
 */
export function registerPickingPipeline(): void {
  setPickingServiceFactory({
    create(host: PickingRendererHost): PickingService {
      return new WebglPickingService(host);
    },
  });
}
