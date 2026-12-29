type AroundCall = (name: string, run: () => unknown) => unknown;
interface Hook {
  invoke: (this: object, ...args: unknown[]) => unknown;
  listeners: Set<AroundCall>;
  original?: PropertyDescriptor;
}
function isMethod(value: unknown): value is Hook["invoke"] {
  return typeof value === "function";
}
const targets = /* @__PURE__ */ new WeakMap<object, Map<string, Hook>>();

/** Records selected calls without replacing accessors or changing the original method's receiver. */
export function observeInspectorMethods(
  target: object,
  names: readonly string[],
  listener: AroundCall,
): () => void {
  let hooks = targets.get(target);
  if (!hooks) {
    hooks = new Map<string, Hook>();
    targets.set(target, hooks);
  }
  const owned: [string, Hook][] = [];
  const release = () => {
    for (const [name, hook] of owned) {
      hook.listeners.delete(listener);
      if (hook.listeners.size) continue;
      if (
        Object.getOwnPropertyDescriptor(target, name)?.value === hook.invoke
      ) {
        if (hook.original) Object.defineProperty(target, name, hook.original);
        else Reflect.deleteProperty(target, name);
      }
      if (hooks.get(name) === hook) hooks.delete(name);
    }
    owned.length = 0;
  };
  try {
    for (const name of new Set(names)) {
      let hook = hooks.get(name);
      if (
        hook &&
        Object.getOwnPropertyDescriptor(target, name)?.value !== hook.invoke
      )
        hook = undefined;
      if (!hook) {
        const original = Object.getOwnPropertyDescriptor(target, name);
        let descriptor = original,
          proto = Reflect.getPrototypeOf(target);
        while (!descriptor && proto) {
          descriptor = Object.getOwnPropertyDescriptor(proto, name);
          proto = Reflect.getPrototypeOf(proto);
        }
        const method: unknown = descriptor?.value;
        if (!isMethod(method))
          throw new TypeError("Expected an observable method: " + name);
        const listeners = new Set<AroundCall>();
        const invoke = function (this: object, ...args: unknown[]) {
          const observers = [...listeners];
          const call = (i: number): unknown =>
            i === observers.length
              ? Reflect.apply(method, this, args)
              : observers[i](name, () => call(i + 1));
          return call(0);
        };
        Object.defineProperty(
          target,
          name,
          original
            ? { ...original, value: invoke }
            : {
                value: invoke,
                configurable: true,
                writable: true,
                enumerable: descriptor!.enumerable,
              },
        );
        hook = { invoke, listeners, original };
        hooks.set(name, hook);
      }
      hook.listeners.add(listener);
      owned.push([name, hook]);
    }
  } catch (error) {
    release();
    throw error;
  }
  return release;
}
