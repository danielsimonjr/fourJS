import { createValueSpan, type InspectorElementLike } from "./utils.js";

/** Construction options for an inspector {@link Tab}. */
export interface InspectorTabOptions {
  readonly id?: string;
  readonly name?: string;
  readonly isBuiltin?: boolean;
}

/** Base inspector tab managed by {@link Profiler} and {@link Inspector}. */
export class Tab {
  readonly id: string;
  readonly name: string;
  readonly domElement: InspectorElementLike;
  isBuiltin: boolean;
  visible = true;
  builtinVisible = true;
  private active = false;
  private _inspector: unknown = null;

  constructor(options: InspectorTabOptions = {}) {
    this.id = options.id ?? "tab";
    this.name = options.name ?? this.id;
    this.isBuiltin = options.isBuiltin ?? false;
    this.domElement = createValueSpan(this.name);
    this.domElement.className = "inspector-tab";
  }

  /** Returns the owning inspector instance passed to {@link Tab.init}. */
  get inspector(): unknown {
    return this._inspector;
  }

  /** Attaches this tab to its owning inspector instance. */
  init(inspector: unknown): void {
    this._inspector = inspector;
  }

  /** Returns whether this tab is currently active. */
  isActive(): boolean {
    return this.active;
  }

  /** Activates or deactivates this tab. */
  setActive(active: boolean): void {
    this.active = Boolean(active);
  }

  /** Makes the tab panel visible. */
  show(): void {
    this.visible = true;
    this.domElement.hidden = false;
    this.domElement.dispatchEvent(new Event("visibilitychange"));
  }

  /** Hides the tab panel. */
  hide(): void {
    this.visible = false;
    this.domElement.hidden = true;
    this.domElement.dispatchEvent(new Event("visibilitychange"));
  }

  /** Marks a built-in tab visible in the tab strip. */
  showBuiltin(): void {
    this.builtinVisible = true;
    this.domElement.dispatchEvent(new Event("visibilitychange"));
  }

  /** Marks a built-in tab hidden in the tab strip. */
  hideBuiltin(): void {
    this.builtinVisible = false;
    this.domElement.dispatchEvent(new Event("visibilitychange"));
  }

  /** Periodic update hook invoked by the owning inspector. */
  update(): void {
    // Subclasses override to refresh live metrics.
  }

  /** Releases tab references. */
  dispose(): void {
    this.active = false;
    this._inspector = null;
  }
}
