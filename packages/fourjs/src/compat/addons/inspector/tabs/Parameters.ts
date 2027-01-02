import { List } from "../ui/List.js";
import { Tab } from "../ui/Tab.js";

/** Parameter inspector tab hosting collapsible parameter control groups. */
export class Parameters extends Tab {
  readonly groups = new Map<string, List>();

  constructor() {
    super({ id: "parameters", name: "Parameters", isBuiltin: true });
  }

  /** Creates or returns a named parameter {@link List} group. */
  createGroup(name: string): List {
    const existing = this.groups.get(name);
    if (existing) return existing;
    const group = new List(name);
    this.groups.set(name, group);
    this.domElement.appendChild(group.domElement);
    return group;
  }
}
