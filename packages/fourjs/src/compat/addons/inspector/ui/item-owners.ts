import type { Item } from "./Item.js";
import type { List } from "./List.js";

/** Tracks the logical parent of each inspector item. */
export const itemOwners = /* @__PURE__ */ new WeakMap<
  Item | List,
  Item | List
>();
