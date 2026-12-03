/** The independent CPU oracle `shader-reflector-check.ts` compares against. */

/** The clear colour both engines draw the scene over. */
export const CLEAR_COLOR: readonly number[];
/** The ground quad's unlit color. */
export const GROUND_COLOR: readonly number[];
/** The sphere's unlit color. */
export const SPHERE_COLOR: readonly number[];
/** Output render size in texels. */
export const OUTPUT: { readonly width: number; readonly height: number };
/** The shared centered perspective camera, in seconds-radians conventions. */
export const CAMERA: {
  readonly eye: readonly number[];
  readonly lookAt: readonly number[];
  readonly up: readonly number[];
  readonly fieldOfViewRadians: number;
  readonly aspect: number;
  readonly near: number;
  readonly far: number;
};
/** The mirror quad's world extent. */
export const MIRROR: {
  readonly width: number;
  readonly depth: number;
  readonly center: readonly number[];
};
/** The ground quad's world extent. */
export const GROUND: {
  readonly width: number;
  readonly depth: number;
  readonly center: readonly number[];
};
/** The reflected sphere. */
export const SPHERE: {
  readonly center: readonly number[];
  readonly radius: number;
};

/**
 * The two compared texels and their colors, derived from the scene geometry
 * alone. `reflection` shows the sphere's mirrored image, `ground` the ground
 * quad behind the mirror.
 */
/**
 * Optional geometry edits for package oracle tests. The browser fixture
 * omits this; the frozen exports are the scene both engines draw.
 */
export interface ReflectorOracleOverrides {
  readonly sphere?: {
    readonly center?: readonly number[];
    readonly radius?: number;
  };
  readonly ground?: {
    readonly center?: readonly number[];
    readonly width?: number;
    readonly depth?: number;
  };
  readonly mirror?: {
    readonly center?: readonly number[];
    readonly width?: number;
    readonly depth?: number;
  };
}

export function reflectorExpectedRows(overrides?: ReflectorOracleOverrides): {
  reflection: { texel: [number, number]; expected: readonly number[] };
  ground: { texel: [number, number]; expected: readonly number[] };
};
