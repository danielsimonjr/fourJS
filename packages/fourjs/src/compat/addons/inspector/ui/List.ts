import type { Item } from "./Item.js";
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
    this.items.push(item);
    this.domElement.appendChild(item.domElement);
    return this;
  }

  /** Removes an {@link Item} from the list. */
  remove(item: Item): this {
    const idx = this.items.indexOf(item);
    if (idx >= 0) {
      this.items.splice(idx, 1);
      this.domElement.removeChild(item.domElement);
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
    return this;
  }
}
