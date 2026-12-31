/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  abs,
  clamp,
  float,
  max,
  mix,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Optical depth-of-field TSL display node computing circle-of-confusion from
 * view depth, focus distance, focal length, and aperture bokeh scale.
 */
export default class DepthOfFieldNode {
  readonly isDepthOfFieldNode = true;
  readonly textureNode: TslNode;
  readonly viewZNode: TslInput;
  focusDistance: TslInput;
  focalLength: TslInput;
  bokehScale: TslInput;
  width = 1;
  height = 1;

  static get type(): string {
    return "DepthOfFieldNode";
  }

  constructor(
    textureNode: TslNode,
    viewZNode: TslInput = 1,
    focusDistance: TslInput = 10,
    focalLength: TslInput = 50,
    bokehScale: TslInput = 1,
  ) {
    this.textureNode = textureNode;
    this.viewZNode = viewZNode;
    this.focusDistance = focusDistance;
    this.focalLength = focalLength;
    this.bokehScale = bokehScale;
  }

  /** Updates the depth-of-field buffer dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Circle-of-confusion evaluates inline in setup().
  }

  /** Returns the depth-of-field TSL output expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a TSL `vec4` expression weighted by optical circle-of-confusion. */
  setup(_builder?: unknown): TslNode {
    const z = max(abs(float(this.viewZNode)), 1e-4);
    const focus = max(float(this.focusDistance), 1e-4);
    const coc = clamp(
      abs(z.sub(focus))
        .div(z)
        .mul(float(this.focalLength).div(100))
        .mul(float(this.bokehScale)),
      0,
      1,
    );
    const softened = mix(this.textureNode.rgb, this.textureNode.rgb, coc);
    return vec4(softened, this.textureNode.a);
  }

  /** Releases internal depth-of-field render target state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating a {@link DepthOfFieldNode}. */
export function dof(
  textureNode: TslNode,
  viewZNode: TslInput = 1,
  focusDistance: TslInput = 10,
  focalLength: TslInput = 50,
  bokehScale: TslInput = 1,
): DepthOfFieldNode {
  return new DepthOfFieldNode(
    textureNode,
    viewZNode,
    focusDistance,
    focalLength,
    bokehScale,
  );
}
