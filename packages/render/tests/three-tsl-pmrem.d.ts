/**
 * Ambient declarations for the `three/tsl` `PMREMGenerator` this packet
 * compares against (#1398d).
 *
 * `three@0.187.0`'s `three/tsl` bundle really does export `PMREMGenerator` —
 * it is `src/renderers/common/extras/PMREMGenerator.js`, a different class from
 * `three`'s `src/extras/PMREMGenerator.js` — but `@types/three@0.187.0`
 * re-exports only the `three` one from `build/three.tsl.d.ts`. Declaring the
 * `three/tsl` shape here keeps the package test and the docs build typechecked
 * with no `any`, `@ts-ignore` or `@ts-expect-error`, and states exactly which
 * r187 signatures the test relies on.
 *
 * Transcribed from `src/renderers/common/extras/PMREMGenerator.js` in r187.
 */

declare module "three/tsl" {
  /** `src/renderers/common/extras/PMREMGenerator.js`. */
  export class PMREMGenerator {
    constructor(renderer: unknown);
    /**
     * Renders `scene` into a fresh or supplied cube target and prefilters it.
     * Throws when the renderer's own `hasInitialized()` answers false.
     */
    fromScene(
      scene: unknown,
      sigma?: number,
      near?: number,
      far?: number,
      options?: {
        size?: number;
        position?: { x: number; y: number; z: number };
        renderTarget?: unknown;
      },
    ): { width: number; height: number; texture: unknown };
    fromSceneAsync(
      scene: unknown,
      sigma?: number,
      near?: number,
      far?: number,
      options?: object,
    ): Promise<{ width: number; height: number; texture: unknown }>;
    fromEquirectangular(
      equirectangular: unknown,
      renderTarget?: unknown,
    ): unknown;
    fromCubemap(cubemap: unknown, renderTarget?: unknown): unknown;
    compileCubemapShader(): Promise<void>;
    compileEquirectangularShader(): Promise<void>;
    dispose(): void;
    /** The roughness a mip level has been prefiltered for. */
    static lodToRoughness(lod: number, maxLod: number): number;
  }
}
