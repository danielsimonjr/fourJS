import {
  NodeBuilder,
  Backend,
  Renderer,
  Lighting,
  GLSLNodeBuilder,
  WGSLNodeBuilder,
  WebGLBackend,
  WebGPUBackend,
} from "three/webgpu";

const classes = {
  NodeBuilder,
  Backend,
  Renderer,
  Lighting,
  GLSLNodeBuilder,
  WGSLNodeBuilder,
  WebGLBackend,
  WebGPUBackend,
};

// One isolated browser page per probe. Observe calls made by the real r187
// implementation while the fixture checks native pixels or compute results.
// This verifies pipeline participation, without claiming an independent
// native equivalent for each internal method.
export async function observe(expected, run) {
  const pending = new Set(),
    restore = [];
  try {
    for (const [name, methods] of Object.entries(expected)) {
      const prototype = classes[name].prototype;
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
    const result = await run();
    if (pending.size)
      throw Error("Unobserved r187 renderer calls " + [...pending].join(", "));
    return result;
  } finally {
    for (const reset of restore.reverse()) reset();
  }
}
