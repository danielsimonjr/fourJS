import {
  ParameterInspector,
  type ParameterElement,
} from "./inspector-parameters.js";

/** Browser Storage operations used by the settings panel. */
export interface InspectorStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

type InspectorRendererSelection = "auto" | "webgl2";

type Scope = "url" | "origin";
const key = "fourjs-inspector-settings";

/** Persistent inspector preferences and opt-in application editor panels. */
export class InspectorSettings {
  readonly #controls: ParameterInspector;
  readonly #preferences = new Map<string, boolean>();
  readonly #defaults = new Map<
    string,
    { initial: boolean; apply: (value: boolean) => void }
  >();
  readonly #enabled = new Set<string>();
  readonly #extensions = new Map<
    string,
    {
      mount: (panel: ParameterInspector) => void;
      panel?: ParameterInspector | undefined;
    }
  >();
  #scope: Scope = "url";
  #forceWebGL = false;
  readonly #onRendererChange?: (selection: InspectorRendererSelection) => void;
  readonly #storage?: InspectorStorage;
  readonly #url: string;
  readonly #host: ParameterElement;

  constructor(
    host: ParameterElement,
    options?: {
      storage?: InspectorStorage;
      url?: string;
      /** Called after a user changes the saved selection. The application can reinitialize its renderer. */
      onRendererChange?: (selection: InspectorRendererSelection) => void;
    },
  ) {
    this.#host = host;
    this.#onRendererChange = options?.onRendererChange;
    const browser = globalThis as {
      localStorage?: InspectorStorage;
      location?: { href: string };
    };
    this.#url = options?.url ?? browser.location?.href ?? "";
    try {
      this.#storage = options?.storage ?? browser.localStorage;
      const raw = this.#storage?.getItem(key);
      if (raw) {
        const state = JSON.parse(raw) as Record<string, unknown> | null;
        if (
          state?.version === 1 &&
          (state.scope === "origin" ||
            (state.scope === "url" && state.url === this.#url)) &&
          Array.isArray(state.enabled)
        ) {
          this.#scope = state.scope;
          this.#forceWebGL = state.forceWebGL === true;
          if (state.preferences && typeof state.preferences === "object") {
            for (const [name, value] of Object.entries(state.preferences)) {
              if (typeof value === "boolean")
                this.#preferences.set(name, value);
            }
          }
          for (const name of state.enabled)
            if (typeof name === "string") this.#enabled.add(name);
        } else this.#storage?.removeItem(key);
      }
    } catch {
      /* unavailable storage leaves controls usable in memory */
    }
    this.#controls = new ParameterInspector(host, "Inspector settings");
    this.#controls.addChoice<Scope>(
      "Save settings",
      new Map([
        ["URL session", "url"],
        ["Keep across origin", "origin"],
      ]),
      () => this.#scope,
      (scope) => this.setScope(scope),
    );
    this.#controls.addAction("Clear settings", () => this.clear());
    this.#controls.addBoolean(
      "Force WebGL",
      () => this.#forceWebGL,
      (force) => {
        if (force === this.#forceWebGL) return;
        this.#forceWebGL = force;
        this.#save();
        this.#onRendererChange?.(this.rendererSelection);
      },
    );
  }

  /** The renderer selection to pass to Application or resolveRenderer for the next initialization. */
  get rendererSelection(): InspectorRendererSelection {
    return this.#forceWebGL ? "webgl2" : "auto";
  }

  /** Selects exact URL or origin-wide persistence. */
  setScope(scope: Scope): void {
    this.#scope = scope;
    this.#save();
    this.#controls.refresh();
  }

  #save(): void {
    try {
      this.#storage?.setItem(
        key,
        JSON.stringify({
          version: 1,
          scope: this.#scope,
          forceWebGL: this.#forceWebGL,
          url: this.#url,
          enabled: [...this.#enabled],
          preferences: Object.fromEntries(this.#preferences),
        }),
      );
    } catch {
      /* blocked storage and quota failures do not interrupt editing */
    }
  }

  /** Binds a saved boolean setting to an application operation and applies it on registration. */
  addBoolean(
    name: string,
    initial: boolean,
    apply: (value: boolean) => void,
  ): void {
    if (!name || this.#defaults.has(name))
      throw new RangeError("A setting needs a unique name.");
    const read = () => this.#preferences.get(name) ?? initial;
    apply(read());
    this.#defaults.set(name, { initial, apply });
    this.#controls.addBoolean(name, read, (value) => {
      apply(value);
      this.#preferences.set(name, value);
      this.#save();
    });
  }

  /** Registers a named editor and restores its last recorded active state. */
  register(name: string, mount: (panel: ParameterInspector) => void): void {
    if (!name || this.#extensions.has(name))
      throw new RangeError("An editor needs a unique name.");
    this.#extensions.set(name, { mount });
    this.#controls.addBoolean(
      name,
      () => this.#enabled.has(name),
      (active) => this.setActive(name, active),
    );
    if (this.#enabled.has(name)) this.setActive(name, true);
  }

  /** Mounts or removes the editor controls and remembers the choice. */
  setActive(name: string, active: boolean): void {
    const entry = this.#extensions.get(name);
    if (!entry) throw new RangeError("Unknown inspector editor.");
    if (active && !entry.panel) {
      const panel = new ParameterInspector(this.#host, name);
      try {
        entry.mount(panel);
      } catch (error) {
        panel.dispose();
        throw error;
      }
      entry.panel = panel;
    } else if (!active) {
      entry.panel?.dispose();
      entry.panel = undefined;
    }
    if (active) this.#enabled.add(name);
    else this.#enabled.delete(name);
    this.#save();
    this.#controls.refresh();
  }

  /** Removes saved preferences and closes all editors. */
  clear(): void {
    const resetRenderer = this.#forceWebGL;
    this.#forceWebGL = false;
    this.#preferences.clear();
    for (const { initial, apply } of this.#defaults.values()) apply(initial);
    this.#enabled.clear();
    this.#scope = "url";
    for (const entry of this.#extensions.values()) {
      entry.panel?.dispose();
      entry.panel = undefined;
    }
    try {
      this.#storage?.removeItem(key);
    } catch {
      /* storage may be disabled */
    }
    this.#controls.refresh();
    if (resetRenderer) this.#onRendererChange?.(this.rendererSelection);
  }

  /** Disconnects all panels while retaining saved preferences for the next session. */
  dispose(): void {
    for (const entry of this.#extensions.values()) entry.panel?.dispose();
    this.#defaults.clear();
    this.#extensions.clear();
    this.#controls.dispose();
  }
}
