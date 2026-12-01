import { modelError } from "./model-package.js";

type Numeric = readonly number[];
const vectorNodes = new Set([
  "normalize",
  "rgbtohsv",
  "hsvtorgb",
  "magnitude",
  "dotproduct",
  "crossproduct",
  "distance",
  "mix",
]);

/** Evaluates constant vector geometry and interpolation nodes using MaterialX port names and defaults. */
export function materialXVector(
  kind: string,
  outputType: string | undefined,
  input: (name: string) => Numeric | undefined,
): Numeric | undefined {
  if (!vectorNodes.has(kind)) return;
  const declaredWidth = Number(
    /^(?:color|vector)([234])$/.exec(outputType ?? "")?.[1] ?? 0,
  );
  function incompatible(): never {
    return modelError(
      "materialx",
      "Incompatible MaterialX component counts for " + kind + ".",
    );
  }
  if (kind === "rgbtohsv" || kind === "hsvtorgb") {
    const color = input("in") ?? [0, 0, 0];
    if ((outputType && outputType !== "color3") || color.length !== 3)
      incompatible();
    const [a, b, c] = color;
    if (kind === "hsvtorgb") {
      const hue = (a - Math.floor(a)) * 6;
      const saturation = b < 0.0001 ? 0 : b;
      return [0, 4, 2].map(
        (offset) =>
          c *
          (1 +
            saturation *
              (Math.max(
                0,
                Math.min(1, Math.abs(((hue + offset) % 6) - 3) - 1),
              ) -
                1)),
      );
    }
    const value = Math.max(a, b, c),
      chroma = value - Math.min(a, b, c);
    if (value <= 0 || chroma === 0) return [0, 0, value];
    const sector =
      value === a
        ? (b - c) / chroma
        : value === b
          ? 2 + (c - a) / chroma
          : 4 + (a - b) / chroma;
    return [(sector < 0 ? sector + 6 : sector) / 6, chroma / value, value];
  }
  if (kind === "mix") {
    const bg = input("bg"),
      fg = input("fg"),
      mix = input("mix");
    const width =
      declaredWidth ||
      (outputType === "float"
        ? 1
        : (bg?.length ?? fg?.length ?? mix?.length ?? 1));
    if (
      (outputType && !declaredWidth && outputType !== "float") ||
      width < 1 ||
      width > 4 ||
      (bg && bg.length !== width) ||
      (fg && fg.length !== width) ||
      (mix && mix.length !== 1 && mix.length !== width)
    )
      incompatible();
    return Array.from({ length: width }, (_, i) => {
      const a = bg?.[i] ?? 0,
        b = fg?.[i] ?? 0,
        t = mix?.[mix.length === 1 ? 0 : i] ?? 0;
      return a + (b - a) * t;
    });
  }
  if (kind === "normalize" || kind === "magnitude") {
    const vector = input("in") ?? Array<number>(declaredWidth || 3).fill(0);
    if (
      vector.length < 2 ||
      vector.length > 4 ||
      (declaredWidth && declaredWidth !== vector.length)
    )
      incompatible();
    const length = Math.hypot(...vector);
    if (kind === "magnitude") return [length];
    return length < 1e-4 ? vector.map(() => 0) : vector.map((v) => v / length);
  }
  const a = input("in1"),
    b = input("in2");
  const width = a?.length ?? b?.length ?? 3;
  if (
    width < 2 ||
    width > 4 ||
    (b && b.length !== width) ||
    (kind === "crossproduct" && width !== 3)
  )
    incompatible();
  if (kind === "crossproduct") {
    if (!a || !b) return [0, 0, 0];
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }
  if (kind === "distance") {
    const deltas = Array.from(
      { length: width },
      (_, i) => (a?.[i] ?? 0) - (b?.[i] ?? 0),
    );
    return [Math.hypot(...deltas)];
  }
  return [a && b ? a.reduce((sum, v, i) => sum + v * b[i], 0) : 0];
}
