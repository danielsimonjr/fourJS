/** Minimal renderer surface accepted by {@link setupWebGLXRFallback}. */
export interface WebGLXRFallbackRendererLike {
  readonly xr?: { enabled?: boolean };
  setSize?: (width: number, height: number) => void;
  render?: (scene: unknown, camera: unknown) => void;
}

/** Configuration for {@link setupWebGLXRFallback}. */
export interface WebGLXRFallbackOptions {
  readonly width?: number;
  readonly height?: number;
}

/** Active WebGL XR fallback controller returned by {@link setupWebGLXRFallback}. */
export interface WebGLXRFallbackHandle {
  enabled: boolean;
  resize(width: number, height: number): void;
  render(scene: unknown, camera: unknown): void;
  dispose(): void;
}

/**
 * Configures a deterministic inline WebGL fallback path when native WebGPU XR
 * or browser WebXR session presentation is unavailable.
 */
export function setupWebGLXRFallback(
  renderer: WebGLXRFallbackRendererLike,
  options: WebGLXRFallbackOptions = {},
): WebGLXRFallbackHandle {
  if (
    typeof options.width === "number" &&
    typeof options.height === "number" &&
    renderer.setSize
  ) {
    renderer.setSize(options.width, options.height);
  }
  const handle: WebGLXRFallbackHandle = {
    enabled: true,
    resize(width: number, height: number): void {
      if (!handle.enabled) return;
      renderer.setSize?.(width, height);
    },
    render(scene: unknown, camera: unknown): void {
      if (!handle.enabled) return;
      renderer.render?.(scene, camera);
    },
    dispose(): void {
      handle.enabled = false;
    },
  };
  return handle;
}
