import { getItem, setItem } from "./Storage.js";

/** Base class for pluggable inspector extensions with persistent JSON state. */
export class Extension {
  readonly name: string;
  inspector: unknown = null;
  state: Record<string, unknown> = {};

  constructor(name = "Extension") {
    this.name = name;
  }

  /** Initializes this extension with its owning {@link Inspector} instance. */
  init(inspector: unknown): void {
    this.inspector = inspector;
    const saved = getItem<Record<string, unknown>>(
      `fourjs-inspector-ext:${this.name}`,
    );
    if (saved) this.deserialize(saved);
  }

  /** Responds to inspector panel layout updates. */
  onLayoutChange(): void {
    // Subclasses override to reflow extension views.
  }

  /** Responds to horizontal/vertical dock orientation changes. */
  onOrientationChange(): void {
    // Subclasses override to adapt extension orientation.
  }

  /** Serializes extension state to a plain object. */
  serialize(): Record<string, unknown> {
    return { ...this.state };
  }

  /** Restores extension state from a plain object. */
  deserialize(data: Record<string, unknown> | null): void {
    if (data && typeof data === "object") {
      this.state = { ...data };
    }
  }

  /** Persists serialized extension state into inspector storage. */
  save(): void {
    setItem(`fourjs-inspector-ext:${this.name}`, this.serialize());
  }

  /** Releases extension resources and detaches from the inspector. */
  dispose(): void {
    this.inspector = null;
  }
}
