import {
  createInspectorElement,
  createValueSpan,
  type InspectorElementLike,
} from "./utils.js";
import { itemOwners } from "./item-owners.js";

/** Collapsible inspector row item supporting nested child items and click callbacks. */
export class Item {
  readonly domElement: InspectorElementLike;
  readonly children: Item[] = [];
  label: string;
  collapsible = false;
  collapsed = false;
  visible = true;
  private value: unknown;
  private readonly labelElement: InspectorElementLike;
  private readonly childContainer = createInspectorElement(
    "div",
    "inspector-item-children",
  );
  private readonly clickListeners: Array<(item: Item) => void> = [];

  constructor(label = "", value: unknown = "") {
    this.label = label;
    this.value = value;
    this.domElement = createInspectorElement("div", "inspector-item");
    this.labelElement = createValueSpan(label);
    // On the label only: a listener on the row would also fire for child rows.
    this.labelElement.addEventListener("click", () => this.triggerClick());
    this.domElement.appendChild(this.labelElement);
    this.domElement.appendChild(this.childContainer);
  }

  /** Appends a child {@link Item} to this item. */
  add(item: Item): this {
    const owner = itemOwners.get(item);
    if (owner === this) return this;
    for (
      let ancestor = itemOwners.get(this);
      ancestor;
      ancestor = itemOwners.get(ancestor)
    ) {
      if (ancestor === item)
        throw new TypeError("An inspector item cannot contain its ancestor.");
    }
    if (item === this)
      throw new TypeError("An inspector item cannot contain itself.");
    owner?.remove(item);
    this.childContainer.appendChild(item.domElement);
    this.children.push(item);
    itemOwners.set(item, this);
    return this;
  }

  /** Removes a child {@link Item} from this item. */
  remove(item: Item): this {
    const idx = this.children.indexOf(item);
    if (idx >= 0) {
      this.childContainer.removeChild(item.domElement);
      this.children.splice(idx, 1);
      itemOwners.delete(item);
    }
    return this;
  }

  /** Enables or disables collapsible disclosure behavior. */
  setCollapsible(collapsible: boolean): this {
    this.collapsible = collapsible;
    this.updateToggler();
    return this;
  }

  /** Updates the collapsible disclosure indicator state. */
  updateToggler(): void {
    this.childContainer.hidden = this.collapsible && this.collapsed;
    this.domElement.className = this.collapsible
      ? this.collapsed
        ? "inspector-item collapsed"
        : "inspector-item expanded"
      : "inspector-item";
  }

  /** Toggles collapsed state when collapsible. */
  toggle(): void {
    if (!this.collapsible) return;
    this.collapsed = !this.collapsed;
    this.updateToggler();
  }

  /** Collapses this item. */
  close(): void {
    this.collapsed = true;
    this.updateToggler();
  }

  /** Shows this item. */
  show(): this {
    this.visible = true;
    this.domElement.hidden = false;
    return this;
  }

  /** Hides this item. */
  hide(): this {
    this.visible = false;
    this.domElement.hidden = true;
    return this;
  }

  /** Returns the current item value. */
  getValue(): unknown {
    return this.value;
  }

  /** Updates the item value and refreshes its display text. */
  setValue(value: unknown): this {
    this.value = value;
    this.labelElement.textContent = `${this.label}: ${String(value)}`;
    return this;
  }

  /** Registers a callback invoked when this item is activated. */
  onItemClick(callback: (item: Item) => void): this {
    this.clickListeners.push(callback);
    return this;
  }

  /** Invokes registered item-click listeners. */
  triggerClick(): void {
    for (const listener of this.clickListeners) listener(this);
  }
}
