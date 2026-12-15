import * as WebGPU from "three/webgpu";
import { expect } from "vitest";

// Observe actual calls inside a synchronous differential fixture. Preserve
// arity (Node.build relies on generate.length), receiver and descriptors.
// These assertions record pipeline execution, not API-level equivalence.
export function withObservedMethods(expected, run) {
  const restore = [];
  const pending = new Set();
  try {
    for (const [name, methods] of Object.entries(expected)) {
      const prototype = Reflect.get(WebGPU, name).prototype;
      for (const method of methods.split(" ")) {
        const descriptor = Object.getOwnPropertyDescriptor(prototype, method);
        const key = name + "#" + method;
        pending.add(key);
        const value = new Proxy(descriptor.value, {
          apply(target, self, args) {
            pending.delete(key);
            return Reflect.apply(target, self, args);
          },
        });
        Object.defineProperty(prototype, method, { ...descriptor, value });
        restore.push(() =>
          Object.defineProperty(prototype, method, descriptor),
        );
      }
    }
    run();
  } finally {
    for (const reset of restore.reverse()) reset();
  }
  expect([...pending], "unobserved r187 methods").toEqual([]);
}
