import { setItem } from "../Storage.js";
import { Tab } from "../ui/Tab.js";

/** Inspector settings tab managing persistent extension toggles and preferences. */
export class Settings extends Tab {
  readonly activeExtensions = new Map<string, boolean>();

  constructor() {
    super({ id: "settings", name: "Settings", isBuiltin: true });
  }

  /** Attaches the settings tab to its owning inspector. */
  override init(inspector: unknown): void {
    super.init(inspector);
  }

  /** Enables or disables a named inspector extension and persists the toggle. */
  setActiveExtension(name: string, active: boolean): void {
    const enabled = Boolean(active);
    this.activeExtensions.set(name, enabled);
    setItem(`fourjs-inspector-ext-enabled:${name}`, enabled);
  }
}
