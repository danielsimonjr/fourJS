import type { Item } from "./Item.js";
import { itemOwners } from "./item-owners.js";
import { createValueSpan, type InspectorElementLike } from "./utils.js";

/** List/grid container hosting inspector {@link Item} entries. */
export class List {
  readonly domElement: InspectorElementLike;
  readonly items: Item[] = [];
  title: string;
  viewMode: "list" | "grid" = "list";
  columns = 1;

  constructor(title = "") {
    this.title = title;
    this.domElement = createValueSpan(title);
    this.domElement.className = "inspector-list";
  }

  /** Adds an {@link Item} to the list. */
  add(item: Item): this {
    const owner = itemOwners.get(item);
    if (owner === this) return this;
    owner?.remove(item);
    this.domElement.appendChild(item.domElement);
    this.items.push(item);
    itemOwners.set(item, this);
    return this;
  }

  /** Removes an {@link Item} from the list. */
  remove(item: Item): this {
    const idx = this.items.indexOf(item);
    if (idx >= 0) {
      this.domElement.removeChild(item.domElement);
      this.items.splice(idx, 1);
      itemOwners.delete(item);
    }
    return this;
  }

  /** Configures grid column count for grid view mode. */
  setGridStyle(columns = 2): this {
    this.columns = Math.max(1, Math.floor(columns));
    this.domElement.style.gridTemplateColumns = `repeat(${this.columns}, 1fr)`;
    return this;
  }

  /** Switches between `"list"` and `"grid"` layout modes. */
  setViewMode(mode: "list" | "grid"): this {
    this.viewMode = mode;
    this.domElement.className =
      mode === "grid" ? "inspector-list grid" : "inspector-list";
    this.domElement.style.display = mode === "grid" ? "grid" : "";
    return this;
  }
}
