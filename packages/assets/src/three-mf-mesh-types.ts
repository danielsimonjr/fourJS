/** A contiguous span of triangle indices sharing the same material or texture group. */
export interface ThreeMfRange {
  readonly firstIndex: number;
  indexCount: number;
  readonly propertyId?: number;
  readonly materialIndex?: number;
}
/** An indexed native triangle mesh. Vertices split only where property assignments differ. */
export interface ThreeMfGeometry {
  readonly mode: "triangles";
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly colors?: Float32Array;
  /** Use extension-provided colors on faces with no material or color resource. */
  readonly vertexColors?: boolean;
  readonly uvs?: Float32Array;
  readonly ranges: readonly ThreeMfRange[];
}

/** One physically based metallic display entry in a 3MF material resource. */
export interface ThreeMfMetallicDisplay {
  readonly name: string;
  readonly metalness: number;
  readonly roughness: number;
}
/** Material property lookup table. Base material names and linear RGBA remain available alongside vertex colors. */
export interface ThreeMfProperties {
  readonly id: number;
  readonly kind: "base" | "color" | "texture";
  readonly colors: readonly (readonly number[])[];
  readonly names: readonly string[];
  readonly coords: readonly (readonly number[])[];
  readonly textureId?: number;
  /** Metallic display values keyed by zero-based base-material index. */
  readonly metallicDisplay?: ReadonlyMap<number, ThreeMfMetallicDisplay>;
}
