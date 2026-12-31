/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  clamp,
  float,
  mix,
  smoothstep,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Scene transition TSL display node blending between two color nodes using a
 * scalar mix ratio or optional grayscale mask texture with threshold smoothing.
 */
export default class TransitionNode {
  readonly isTransitionNode = true;
  readonly nodeA: TslNode;
  readonly nodeB: TslNode;
  mixRatio: TslInput;
  mixTexture: TslNode | null;
  threshold: TslInput;
  useTexture: TslInput;

  static get type(): string {
    return "TransitionNode";
  }

  constructor(
    nodeA: TslNode,
    nodeB: TslNode,
    mixRatio: TslInput = 0,
    mixTexture: TslNode | null = null,
    threshold: TslInput = 0.3,
    useTexture: TslInput = 0,
  ) {
    this.nodeA = nodeA;
    this.nodeB = nodeB;
    this.mixRatio = mixRatio;
    this.mixTexture = mixTexture;
    this.threshold = threshold;
    this.useTexture = useTexture;
  }

  /** Builds a threshold-masked or linear crossfade TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const ratio = clamp(float(this.mixRatio), 0, 1);
    if (!this.mixTexture) {
      return mix(this.nodeA, this.nodeB, ratio);
    }
    const mask = this.mixTexture.r;
    const edge = clamp(float(this.threshold), 0.001, 1);
    const masked = smoothstep(ratio.sub(edge), ratio.add(edge), mask);
    const blend = mix(ratio, masked, clamp(float(this.useTexture), 0, 1));
    return mix(this.nodeA, this.nodeB, blend);
  }
}

/** Factory creating a {@link TransitionNode}. */
export function transition(
  nodeA: TslNode,
  nodeB: TslNode,
  mixRatio: TslInput = 0,
  mixTexture: TslNode | null = null,
  threshold: TslInput = 0.3,
  _transitionSmoothness: TslInput = 0,
  useTexture: TslInput = 0,
): TransitionNode {
  return new TransitionNode(
    nodeA,
    nodeB,
    mixRatio,
    mixTexture,
    threshold,
    useTexture,
  );
}
