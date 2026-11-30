import { ModelBudget, modelError } from "./model-package.js";
/** Retained XML node with local tag names, attributes, children and text. */
export interface Element {
  name: string;
  attrs: Record<string, string>;
  children: Element[];
  text: string;
}
/** Report a COLLADA document error. */
export function reject(message: string): never {
  return modelError("collada", message);
}
/** Read a nonnegative decimal integer safely. */
export function integer(value: string | undefined): number {
  if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    reject("Invalid COLLADA integer.");
  return Number(value);
}
/** Resolve a local fragment reference to its ID. */
export function local(value: string | undefined): string {
  if (!value?.startsWith("#") || value.length < 2)
    reject("Expected local COLLADA reference.");
  return value.slice(1);
}
/** Select direct children with the requested tag name. */
export function children(el: Element, name: string) {
  return el.children.filter((c) => c.name === name);
}
/** Require exactly one direct child with the requested tag name. */
export function one(el: Element, name: string) {
  const found = children(el, name);
  if (found.length !== 1) reject("Expected one COLLADA " + name + ".");
  return found[0];
}
/** Read finite numeric tokens and account for decoded storage. */
export function numbers(el: Element, budget: ModelBudget, indices = false) {
  const result: number[] = [];
  for (const match of el.text.matchAll(/\S+/g)) {
    budget.take(8);
    const n = indices ? integer(match[0]) : Number(match[0]);
    if (!Number.isFinite(Math.fround(n))) reject("Invalid COLLADA number.");
    result.push(n);
  }
  return result;
}
