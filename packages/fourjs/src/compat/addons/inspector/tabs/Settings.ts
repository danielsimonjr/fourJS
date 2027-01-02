import { getItem, setItem, storageKeys } from "../Storage.js";
import { Tab } from "../ui/Tab.js";

const extensionPrefix = "fourjs-inspector-ext-enabled:";

/** Inspector settings tab managing persistent extension toggles and preferences. */
export class Settings extends Tab {
  readonly activeExtensions = new Map<string, boolean>();

  constructor() {
    super({ id: "settings", name: "Settings", isBuiltin: true });
    for (const key of storageKeys(extensionPrefix)) {
      const enabled = getItem(key);
      if (typeof enabled === "boolean") {
        this.activeExtensions.set(key.slice(extensionPrefix.length), enabled);
      }
    }
  }

  /** Attaches the settings tab to its owning inspector. */
  override init(inspector: unknown): void {
    super.init(inspector);
  }

  /** Enables or disables a named inspector extension and persists the toggle. */
  setActiveExtension(name: string, active: boolean): void {
    const enabled = Boolean(active);
    this.activeExtensions.set(name, enabled);
    setItem(extensionPrefix + name, enabled);
  }
}
