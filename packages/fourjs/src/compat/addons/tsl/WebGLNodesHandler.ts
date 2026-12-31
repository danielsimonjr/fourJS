/** Build snapshot returned by {@link WebGLNodesHandler.build}. */
export interface WebGLNodesBuildResult {
  readonly renderer: unknown;
  readonly object: unknown;
  readonly lights: readonly unknown[];
  readonly geometry: unknown;
  readonly parameters: Record<string, unknown>;
}

/**
 * Coordinates node-material updates and uniform-group collection for the
 * WebGL compatibility bridge (`three/addons/tsl/WebGLNodesHandler.js`).
 */
export class WebGLNodesHandler {
  renderer: unknown = null;
  object: unknown = null;
  lights: unknown[] = [];
  geometry: unknown = null;
  parameters: Record<string, unknown> = {};
  readonly #uniformsGroups: unknown[] = [];
  #rendering = false;

  /** Associates the active WebGL renderer with this handler. */
  setRenderer(renderer: unknown): this {
    this.renderer = renderer;
    return this;
  }

  /** Sets the active scene object being prepared for node rendering. */
  setObject(object: unknown): this {
    this.object = object;
    return this;
  }

  /** Marks the start of a frame render pass. */
  renderStart(): void {
    this.#rendering = true;
  }

  /** Marks the end of a frame render pass. */
  renderEnd(): void {
    this.#rendering = false;
  }

  /** Records active geometry attributes for the current draw item. */
  updateGeometryAttributes(geometry: unknown): void {
    this.geometry = geometry;
  }

  /** Records the current scene light list for node-material updates. */
  updateLights(lights: readonly unknown[]): void {
    this.lights = [...lights];
  }

  /** Updates bound node references for `object`. */
  updateNodes(object: unknown = this.object): void {
    this.object = object;
  }

  /** Records program shader parameters before compilation or update. */
  updateShaderParameters(parameters: Record<string, unknown>): void {
    this.parameters = parameters;
  }

  /** Handles post-program-update synchronization hooks. */
  onUpdateProgram(parameters: Record<string, unknown>): void {
    this.parameters = parameters;
  }

  /** Returns collected uniform groups for the current node program. */
  collectUniformsGroups(): unknown[] {
    return [...this.#uniformsGroups];
  }

  /** Produces a snapshot of the current bound node-rendering state. */
  build(): WebGLNodesBuildResult {
    return {
      renderer: this.renderer,
      object: this.object,
      lights: [...this.lights],
      geometry: this.geometry,
      parameters: this.#rendering ? { ...this.parameters } : this.parameters,
    };
  }
}
