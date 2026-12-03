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
 *   count. A multisampled surface additionally resolves into a
 *   single-sampled image, and that image costs the same as one sample, so it is
 *   added exactly once — the same rule `@fourjs/render`'s
 *   `renderTargetByteLength` applies to a target's colour attachment.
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

/**
 * One sampled texture as the application describes it.
 *
 * The defaults are the RGBA8 case every fourJS `Texture` uses: four bytes per
 * texel, one layer, one sample. Override them for a half-float surface (8), a
 * single-channel surface (1), an array or volume (`depth`), or a multisampled
 * surface (`samples`).
 */
export interface InspectorTextureDescription {
  readonly width: number;
  readonly height: number;
  /** Bytes per texel at one sample. Defaults to 4 (RGBA8). */
  readonly bytesPerTexel?: number;
  /** Layers for an array, slices for a volume, faces for a cube. Defaults to 1. */
  readonly depth?: number;
  /** Raster samples per texel. Defaults to 1; values above 1 add their resolve image. */
  readonly samples?: number;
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
  /** Total bytes of those textures **and** the targets below, including resolves. */
  readonly textureBytes: number;
  /** Offscreen targets described. */
  readonly targets: number;
  /** Colour-attachment bytes of those targets, included in {@link textureBytes}. */
  readonly targetColorBytes: number;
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
 * //   textureBytes: 64, targets: 0, targetColorBytes: 0, totalBytes: 100 }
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
    bufferBytes += requireInteger(buffer.byteLength, 0, "buffer byteLength");
  }

  let textureBytes = 0;
  for (const texture of textures) {
    const width = requireInteger(texture.width, 0, "texture width");
    const height = requireInteger(texture.height, 0, "texture height");
    const depth = requireInteger(texture.depth ?? 1, 1, "texture depth");
    const bytesPerTexel = requireInteger(
      texture.bytesPerTexel ?? 4,
      1,
      "texture bytesPerTexel",
    );
    const samples = requireInteger(texture.samples ?? 1, 1, "texture samples");
    const image = width * height * depth * bytesPerTexel;
    // A multisampled sampled texture is storage, not a raster destination: the
    // extra samples are what the backend keeps, and there is no resolve image
    // unless a target asks for one. `samples` is therefore multiplied as-is.
    textureBytes += image * samples;
  }

  let targetColorBytes = 0;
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
    const color = width * height * colorBytesPerTexel;
    const depth = width * height * depthBytesPerTexel;
    // The resolve image is one sample's worth of colour, allocated once
    // whatever the sample count — the rule `renderTargetByteLength` states.
    targetColorBytes += (color + depth) * samples + (samples > 1 ? color : 0);
  }

  textureBytes += targetColorBytes;
  return {
    programs,
    buffers: buffers.length,
    bufferBytes,
    textures: textures.length,
    textureBytes,
    targets: targets.length,
    targetColorBytes,
    totalBytes: bufferBytes + textureBytes,
  };
}
