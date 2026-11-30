/** Optional spotlight shader transform installed before native program compilation. */
export let glIesShader: ((source: string) => string) | undefined;

/** Installs the photometric transform for shaded fragment programs. */
export function setGlIesShader(transform: (source: string) => string): void {
  glIesShader = transform;
}
