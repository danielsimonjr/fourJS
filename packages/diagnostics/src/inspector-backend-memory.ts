/**
 * Inspector accounting for the GPU resources an **application describes** —
 * program variants, uploaded buffers, sampled textures and offscreen targets
 * (§84's memory counters, §83's explicit lifetimes).
 *
 * The r187 inspector's Memory tab reads `renderer.info.memory`: a program count,
 * an attribute and index byte total, and a texture byte total. fourJS has the
 * §83 totals for the resources it *knows* it holds (a `Texture`, a
 * `BufferGeometry`, a `RenderTarget` each bills itself), but it has no
 * single counter for the general population — uniform and storage buffers,
 * the application's own compiled variants, and the CPU-side descriptors behind
 * a texture the backend uploaded once. This module is that counter, and it is
 * deliberately **fed by the application**: the caller walks its own scene,
 * says what it uploaded, and gets the integers back.
 *
 * ## Why the application describes, rather than the backend querying
 *
 * A driver query answers a different question — see the module's sibling
 * `resource-audit.ts`. Physical residency is not observable from JavaScript
 * without extension or vendor-specific APIs, and a number that silently
 * changed meaning (bytes *requested* versus bytes *resident*) is exactly the
 * confident wrong answer §84 exists to prevent. So the count is arithmetic on
 * descriptions: exact, reproducible, identical on both backends, and honest
 * about being a description rather than a measurement.
 *
 * ## What each total means
 *
 * - **Programs** — one per distinct compiled variant key. A scene that draws
 *   two meshes through one material describes `["unlit"]` and counts **one**:
 *   the backend compiled the variant once. r187 counts pipeline *stages*, so
 *   its `renderer.info.memory.programs` is two per surface variant; the counts
 *   are related but not interchangeable, and the comparison fixture asserts
 *   both sides against their own model rather than pretending they match.
 * - **Buffer bytes** — the sum of each uploaded buffer's `byteLength`, which is
 *   what the backend transferred: `BufferGeometry.byteLength` covers its
 *   attribute and index arrays, and a caller with uniform or storage buffers
 *   describes those too.
 * - **Texture bytes** — width × height × depth × bytes per texel × sample
 *   count, plus optional mip chains and explicit totals. A multisampled surface
 *   additionally resolves into a single-sampled image, and that image costs the
 *   same as one sample, so it is added exactly once — the same rule
 *   `@fourjs/render`'s `renderTargetByteLength` applies to a target's colour
 *   attachment.
 *
 * Nothing here allocates after the description array's own lifetime: the
 * summariser returns one plain record and reads no clock, so an overlay may
 * sample it every frame (§84, plan D7).
 */

/** One uploaded buffer as the application describes it. */
export interface InspectorBufferDescription {
  /** Name shown beside the row's count, for error messages and diagnostics. */
  readonly label?: string;
  /** Bytes the backend transferred for this buffer. A finite integer ≥ 0. */
  readonly byteLength: number;
}

/** One mip level beyond the base level of a sampled texture. */
export interface InspectorTextureMipmapDescription {
  readonly width: number;
  readonly height: number;
  /**
   * Stored mip bytes when known (compressed or already uploaded). Otherwise
   * width × height × depth × bytesPerTexel is used for this level.
   */
  readonly byteLength?: number;
}

/**
 * One sampled texture as the application describes it.
 *
 * The defaults are the RGBA8 case every fourJS `Texture` uses: four bytes per
 * texel, one layer, one sample. Override them for a half-float surface (8), a
 * single-channel surface (1), an array or volume (`depth`), or a multisampled
 * surface (`samples`).
 *
 * When {@link byteLength} is set, it is the total stored size the application
 * knows (BC/ETC/ASTC blocks, external uploads). r187's compressed placeholder of
 * one byte is **not** copied automatically — set `byteLength` to match what you
 * want to report.
 *
 * Mip storage: set {@link generateMipmaps} to approximate r187's chain
 * (`Math.round(size * 1.333)` in `Info._getTextureMemorySize`, not 4/3), or
 * list explicit levels in {@link mipmaps}. Omitted mip fields bill the base
 * level only (a deliberate divergence from r187 until the caller describes the
 * chain).
 */
export interface InspectorTextureDescription {
  readonly width: number;
  readonly height: number;
  /** Bytes per texel at one sample. Defaults to 4 (RGBA8). */
  readonly bytesPerTexel?: number;
  /** Layers for an array, slices for a volume, faces for a cube. Defaults to 1. */
  readonly depth?: number;
  /** Raster samples per texel. Defaults to 1; values above 1 multiply storage. */
  readonly samples?: number;
  /**
   * Total bytes when block-compressed or otherwise known. Overrides the
   * width×height product for the base level (mip extras still apply).
   */
  readonly byteLength?: number;
  /** Approximate a generated mip chain the way r187's Info module does (`size * 1.333`). */
  readonly generateMipmaps?: boolean;
  /** Explicit mip levels billed in addition to the base level. */
  readonly mipmaps?: readonly InspectorTextureMipmapDescription[];
}

/**
 * One offscreen colour target as the application describes it.
 *
 * `samples > 1` bills the multisampled colour attachment **and** the
 * single-sampled resolve image it is blitted into, which is what the backends
 * allocate and what the inspector's existing render-target row already
 * reports.
 */
export interface InspectorRenderTargetDescription {
  readonly width: number;
  readonly height: number;
  /** Bytes per texel of the colour attachment. Defaults to 4 (RGBA8). */
  readonly colorBytesPerTexel?: number;
  /** Bytes per texel of the depth attachment, or `0` (the default) for none. */
  readonly depthBytesPerTexel?: number;
  /** Raster samples per texel. Defaults to 1. */
  readonly samples?: number;
}

/**
 * What an application uploaded, described for the inspector.
 *
 * Every field is optional: a caller with no programs to report may omit
 * `programs` entirely and the count reads `0`. That is a described zero ("I
 * uploaded none"), which is a different answer from "not measured" — this
 * module has no unmeasured state, because a description is the application's
 * own statement.
 */
export interface InspectorBackendMemoryDescription {
  /** Distinct compiled variant keys, in the order the application compiled them. */
  readonly programs?: readonly string[];
  readonly buffers?: readonly InspectorBufferDescription[];
  readonly textures?: readonly InspectorTextureDescription[];
  readonly targets?: readonly InspectorRenderTargetDescription[];
}

/** The integers the inspector's backend rows report. */
export interface InspectorBackendMemory {
  /** Distinct compiled program variants; see {@link countProgramVariants}. */
  readonly programs: number;
  /** Uploaded buffers described. */
  readonly buffers: number;
  /** Total bytes of those buffers. */
  readonly bufferBytes: number;
  /** Sampled textures described, targets excluded. */
  readonly textures: number;
  /** Total bytes of those textures and all target attachments below. */
  readonly textureBytes: number;
  /** Offscreen targets described. */
  readonly targets: number;
  /**
   * Colour-attachment bytes of those targets (resolve included), included in
   * {@link textureBytes}. Matches {@link @fourjs/render!RendererResourceAllocations.targetColorBytes | RendererResourceAllocations.targetColorBytes}.
   */
  readonly targetColorBytes: number;
  /** Depth-attachment bytes of those targets, included in {@link textureBytes}. */
  readonly targetDepthBytes: number;
  /** Buffer plus texture bytes — the number the panel's graph plots. */
  readonly totalBytes: number;
}

/** Rejects a value that is not a finite integer at or above `minimum` (§85). */
function requireInteger(value: number, minimum: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(
      `Inspector backend memory: ${name} must be a finite integer ≥ ` +
        `${String(minimum)}; received ${String(value)}.`,
    );
  }
  return value;
}

function safeAdd(accumulator: number, addend: number, label: string): number {
  if (addend === 0) return accumulator;
  const next = accumulator + addend;
  if (!Number.isSafeInteger(next)) {
    throw new RangeError(
      `Inspector backend memory: ${label} exceeds Number.MAX_SAFE_INTEGER.`,
    );
  }
  return next;
}

function safeProduct(factors: readonly number[], label: string): number {
  let product = 1;
  for (const factor of factors) {
    if (factor === 0) return 0;
    product *= factor;
    if (!Number.isSafeInteger(product)) {
      throw new RangeError(
        `Inspector backend memory: ${label} exceeds Number.MAX_SAFE_INTEGER.`,
      );
    }
  }
  return product;
}

/**
 * How many **distinct** program variants a key list describes — one compiled
 * program per distinct key, however many meshes or materials named it.
 *
 * ```ts
 * countProgramVariants(["unlit", "unlit", "lit"]); // 2
 * ```
 *
 * An empty list describes no program; a caller that has compiled nothing
 * reports `0`, not "unknown". Keys are compared as exact strings: the caller's
 * key is a statement about which compiler input the backend saw, and this
 * function does not guess that `"unlit:flat"` and `"unlit"` are the same.
 */
export function countProgramVariants(keys: readonly string[]): number {
  return new Set(keys).size;
}

function textureBaseBytes(
  texture: InspectorTextureDescription,
  width: number,
  height: number,
  depth: number,
  bytesPerTexel: number,
): number {
  if (texture.byteLength !== undefined) {
    return requireInteger(texture.byteLength, 0, "texture byteLength");
  }
  return safeProduct([width, height, depth, bytesPerTexel], "texture storage");
}

function describedTextureBytes(texture: InspectorTextureDescription): number {
  const width = requireInteger(texture.width, 0, "texture width");
  const height = requireInteger(texture.height, 0, "texture height");
  const depth = requireInteger(texture.depth ?? 1, 1, "texture depth");
  const bytesPerTexel = requireInteger(
    texture.bytesPerTexel ?? 4,
    1,
    "texture bytesPerTexel",
  );
  const samples = requireInteger(texture.samples ?? 1, 1, "texture samples");

  let size = textureBaseBytes(texture, width, height, depth, bytesPerTexel);

  const mipmaps = texture.mipmaps ?? [];
  if (mipmaps.length > 0) {
    for (let i = 0; i < mipmaps.length; i++) {
      const mip = mipmaps[i];
      const levelLabel = `texture mipmaps[${String(i)}]`;
      if (mip.byteLength !== undefined) {
        size = safeAdd(
          size,
          requireInteger(mip.byteLength, 0, `${levelLabel}.byteLength`),
          "texture mip chain",
        );
      } else {
        const mipWidth = requireInteger(mip.width, 1, `${levelLabel}.width`);
        const mipHeight = requireInteger(mip.height, 1, `${levelLabel}.height`);
        size = safeAdd(
          size,
          safeProduct([mipWidth, mipHeight, depth, bytesPerTexel], levelLabel),
          "texture mip chain",
        );
      }
    }
  } else if (texture.generateMipmaps) {
    // r187 Info.js: `size = size * 1.333` then `return Math.round(size)`.
    // `1.333` is not 4/3; a 16×8 RGBA8 base (512 bytes) is 682 vs 683.
    const withMips = Math.round(size * 1.333);
    if (!Number.isSafeInteger(withMips)) {
      throw new RangeError(
        "Inspector backend memory: generated mip chain exceeds Number.MAX_SAFE_INTEGER.",
      );
    }
    size = withMips;
  }

  return safeProduct([size, samples], "texture storage with samples");
}

/**
 * Sums a description into the integers the inspector reports.
 *
 * ```ts
 * summarizeBackendMemory({
 *   programs: ["unlit"],
 *   buffers: [{ byteLength: 36 }],
 *   textures: [{ width: 4, height: 4 }],
 * });
 * // { programs: 1, buffers: 1, bufferBytes: 36, textures: 1,
 * //   textureBytes: 64, targets: 0, targetColorBytes: 0,
 * //   targetDepthBytes: 0, totalBytes: 100 }
 * ```
 *
 * Throws `RangeError` for a non-integer or negative size (§85): a description
 * with a fractional texel count is a caller bug, and rounding it would make the
 * total quietly not add up. Omitting the description entirely is legal and
 * summarises to all zeros.
 */
export function summarizeBackendMemory(
  description: InspectorBackendMemoryDescription = {},
): InspectorBackendMemory {
  const programs = countProgramVariants(description.programs ?? []);
  const buffers = description.buffers ?? [];
  const textures = description.textures ?? [];
  const targets = description.targets ?? [];

  let bufferBytes = 0;
  for (const buffer of buffers) {
    bufferBytes = safeAdd(
      bufferBytes,
      requireInteger(buffer.byteLength, 0, "buffer byteLength"),
      "buffer bytes",
    );
  }

  let textureBytes = 0;
  for (const texture of textures) {
    textureBytes = safeAdd(
      textureBytes,
      describedTextureBytes(texture),
      "texture bytes",
    );
  }

  let targetColorBytes = 0;
  let targetDepthBytes = 0;
  for (const target of targets) {
    const width = requireInteger(target.width, 0, "target width");
    const height = requireInteger(target.height, 0, "target height");
    const colorBytesPerTexel = requireInteger(
      target.colorBytesPerTexel ?? 4,
      1,
      "target colorBytesPerTexel",
    );
    const depthBytesPerTexel = requireInteger(
      target.depthBytesPerTexel ?? 0,
      0,
      "target depthBytesPerTexel",
    );
    const samples = requireInteger(target.samples ?? 1, 1, "target samples");
    const color = safeProduct(
      [width, height, colorBytesPerTexel],
      "target colour attachment",
    );
    const depth = safeProduct(
      [width, height, depthBytesPerTexel],
      "target depth attachment",
    );
    // The resolve image is one sample's worth of colour, allocated once
    // whatever the sample count — the rule `renderTargetByteLength` states.
    const colorBilled = safeAdd(
      safeProduct([color, samples], "multisampled target colour"),
      samples > 1 ? color : 0,
      "target colour with resolve",
    );
    const depthBilled =
      depthBytesPerTexel > 0
        ? safeProduct([depth, samples], "multisampled target depth")
        : 0;
    targetColorBytes = safeAdd(
      targetColorBytes,
      colorBilled,
      "target colour bytes",
    );
    targetDepthBytes = safeAdd(
      targetDepthBytes,
      depthBilled,
      "target depth bytes",
    );
  }

  textureBytes = safeAdd(
    safeAdd(textureBytes, targetColorBytes, "texture and target colour bytes"),
    targetDepthBytes,
    "texture and target depth bytes",
  );
  return {
    programs,
    buffers: buffers.length,
    bufferBytes,
    textures: textures.length,
    textureBytes,
    targets: targets.length,
    targetColorBytes,
    targetDepthBytes,
    totalBytes: safeAdd(bufferBytes, textureBytes, "total bytes"),
  };
}
