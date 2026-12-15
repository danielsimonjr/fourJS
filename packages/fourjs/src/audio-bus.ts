/** A Web Audio graph node with destination-specific connections. */
export interface AudioRouteNode {
  readonly context: object;
  connect(destination: AudioRouteNode): unknown;
  disconnect(destination: AudioRouteNode): void;
}

/** A listener or source mix with replaceable Web Audio filters and independent output gain. */
export class AudioBus<G extends AudioRouteNode> {
  /** Connect sources or child buses here. */
  readonly input: G;
  /** Post-filter gain, also suitable for a parallel analyser tap. */
  readonly output: G;
  private chain: readonly AudioRouteNode[] = Object.freeze([]);
  private disposed = false;
  private readonly sources = new Map<AudioRouteNode, () => void>();

  constructor(
    private readonly destination: AudioRouteNode & {
      readonly context: { createGain(): G };
    },
  ) {
    const context = destination.context;
    this.input = context.createGain();
    this.output = context.createGain();
    this.input.connect(this.output);
    this.output.connect(destination);
  }

  /** Routes an external media stream, element or other source into this bus. Release disconnects only this edge and never stops playback. */
  connectSource(source: AudioRouteNode): () => void {
    if (this.disposed) throw new Error("Audio bus is disposed.");
    const existing = this.sources.get(source);
    if (existing) return existing;
    if (
      source.context !== this.input.context ||
      source === this.input ||
      source === this.output ||
      source === this.destination ||
      this.chain.includes(source)
    )
      throw new RangeError(
        "Sources must be independent nodes in the same audio context.",
      );
    source.connect(this.input);
    const release = () => {
      if (this.sources.get(source) !== release) return;
      source.disconnect(this.input);
      this.sources.delete(source);
    };
    this.sources.set(source, release);
    return release;
  }
  /** Current ordered filter chain. Each supplied filter remains owned by its caller. */
  get filters(): readonly AudioRouteNode[] {
    return this.chain;
  }

  /** Replaces the serial filters while preserving unrelated connections on shared nodes. */
  setFilters(filters: readonly AudioRouteNode[]): void {
    if (this.disposed) throw new Error("Audio bus is disposed.");
    if (
      filters.some(
        (node) =>
          node.context !== this.input.context ||
          node === this.input ||
          node === this.output ||
          node === this.destination ||
          this.sources.has(node),
      ) ||
      new Set(filters).size !== filters.length
    )
      throw new RangeError(
        "Filters must be distinct nodes in the same audio context.",
      );
    const next = Object.freeze([...filters]);
    this.disconnectChain();
    try {
      this.connectChain(next);
    } catch (error) {
      this.connectChain(this.chain);
      throw error;
    }
    this.chain = next;
  }

  private connectChain(filters: readonly AudioRouteNode[]): void {
    const nodes = [this.input, ...filters, this.output];
    let edge = 0;
    try {
      for (; edge < nodes.length - 1; edge++)
        nodes[edge].connect(nodes[edge + 1]);
    } catch (error) {
      while (edge > 0) {
        edge--;
        nodes[edge].disconnect(nodes[edge + 1]);
      }
      throw error;
    }
  }

  private disconnectChain(): void {
    const nodes = [this.input, ...this.chain, this.output];
    for (let i = 1; i < nodes.length; i++) nodes[i - 1].disconnect(nodes[i]);
  }

  /** Disconnects this bus from its destination and releases its filter chain. */
  dispose(): void {
    if (this.disposed) return;
    for (const release of this.sources.values()) release();
    this.disconnectChain();
    this.output.disconnect(this.destination);
    this.chain = [];
    this.disposed = true;
  }
}
