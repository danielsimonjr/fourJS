import { FakeElement } from "./helpers.js";

export function referenceDocument() {
  return {
    createElementNS(_ns, tag) {
      const el = new FakeElement(tag);
      el.childNodes = el.children;
      el.style = {};
      return el;
    },
  };
}
