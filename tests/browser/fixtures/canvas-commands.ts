/**
 * Recorded 2D canvas drawing. Antialiasing and gradients depend on the CPU, so
 * recorded canvas pixels match only the machine that drew them. Record the
 * commands instead, and draw them again in the browser under test.
 */
type Argument = string | number;
interface Gradient {
  readonly gradient: "createLinearGradient" | "createRadialGradient";
  readonly args: number[];
  readonly stops: [number, string][];
}
/** A method call with its arguments, or one property assignment. */
export type CanvasCommand =
  | [method: string, ...args: Argument[]]
  | { readonly [property: string]: Argument | Gradient };

type Context = Record<string, unknown>;

/** Wraps a 2D context so that every call and assignment is also logged. */
export function observeCanvas(
  context: CanvasRenderingContext2D,
  commands: CanvasCommand[],
): CanvasRenderingContext2D {
  const gradients = new Map<unknown, Gradient>();
  return new Proxy(context, {
    get(target, name: string) {
      const value = (target as unknown as Context)[name];
      if (typeof value !== "function") return value;
      return (...args: Argument[]) => {
        const result: unknown = Reflect.apply(value, target, args);
        if (/^create(?:Linear|Radial)Gradient$/.test(name)) {
          const gradient = result as CanvasGradient,
            stops: [number, string][] = [];
          gradients.set(gradient, {
            gradient: name as Gradient["gradient"],
            args: args as number[],
            stops,
          });
          gradient.addColorStop = (offset, color) => {
            stops.push([offset, color]);
            CanvasGradient.prototype.addColorStop.call(gradient, offset, color);
          };
        } else commands.push([name, ...args]);
        return result;
      };
    },
    set(target, name: string, value: Argument) {
      commands.push({ [name]: gradients.get(value) ?? value });
      return Reflect.set(target, name, value, target);
    },
  });
}

/** Draws logged commands on a new canvas and returns its RGBA bytes, top row first. */
export function replayCanvas(
  width: number,
  height: number,
  commands: readonly CanvasCommand[],
): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!,
    target = context as unknown as Context;
  const invoke = (name: string, args: Argument[]): unknown =>
    Reflect.apply(
      target[name] as (...values: Argument[]) => unknown,
      context,
      args,
    );
  for (const command of commands) {
    if (Array.isArray(command)) {
      const [name, ...args] = command;
      invoke(name, args);
      continue;
    }
    for (const [name, value] of Object.entries(command)) {
      if (typeof value !== "object") {
        target[name] = value;
        continue;
      }
      const gradient = invoke(value.gradient, value.args) as CanvasGradient;
      for (const [offset, color] of value.stops)
        gradient.addColorStop(offset, color);
      target[name] = gradient;
    }
  }
  return context.getImageData(0, 0, width, height).data;
}

/** FNV-1a over the logged commands, for drawings too long to record. */
export function commandChecksum(commands: readonly CanvasCommand[]): number {
  const text = JSON.stringify(commands);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}
