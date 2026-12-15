import type { Node } from "@fourjs/scene";

/** Dispatched event with the receiving object attached during delivery. */
export interface Event {
  type: string;
  target?: EventDispatcher | null;
  [key: string]: unknown;
}
type Listener = (this: EventDispatcher, event: Event) => void;

/** Listeners added or removed during dispatch affect subsequent dispatches. */
export class EventDispatcher {
  readonly #listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, listener: Listener): void {
    const listeners = this.#listeners.get(type) ?? new Set<Listener>();
    listeners.add(listener);
    this.#listeners.set(type, listeners);
  }
  hasEventListener(type: string, listener: Listener): boolean {
    return this.#listeners.get(type)?.has(listener) ?? false;
  }
  removeEventListener(type: string, listener: Listener): void {
    this.#listeners.get(type)?.delete(listener);
  }
  dispatchEvent(event: Event): void {
    const listeners = this.#listeners.get(event.type);
    if (!listeners) return;
    event.target = this;
    try {
      for (const listener of [...listeners]) listener.call(this, event);
    } finally {
      event.target = null;
    }
  }
}

/** Keep signed JavaScript mask operations separate from the unsigned native layer mask. */
export class Layers {
  #mask = 1;
  constructor(private readonly node?: Node) {
    this.#mask = node?.layers ?? 1;
  }
  get mask(): number {
    if (this.node && this.#mask >>> 0 !== this.node.layers)
      this.#mask = this.node.layers;
    return this.#mask;
  }
  set mask(value: number) {
    this.#mask = value;
    if (this.node) this.node.layers = value >>> 0;
  }
  set(layer: number): void {
    this.mask = (1 << layer) >>> 0;
  }
  enable(layer: number): void {
    this.mask |= 1 << layer;
  }
  disable(layer: number): void {
    this.mask &= ~(1 << layer);
  }
  toggle(layer: number): void {
    this.mask ^= 1 << layer;
  }
  enableAll(): void {
    this.mask = -1;
  }
  disableAll(): void {
    this.mask = 0;
  }
  test(other: Layers): boolean {
    return (this.mask & other.mask) !== 0;
  }
  isEnabled(layer: number): boolean {
    return (this.mask & (1 << layer)) !== 0;
  }
}
