import { modelError } from "./model-package.js";

type Numeric = readonly number[];
const vectorNodes = new Set([
  "normalize",
  "rotate2d",
  "rotate3d",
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
  if (kind === "rotate2d" || kind === "rotate3d") {
    const width = kind === "rotate2d" ? 2 : 3;
    const v = input("in") ?? Array<number>(width).fill(0),
      amount = input("amount") ?? [0];
    if (
      (outputType && outputType !== "vector" + width) ||
      v.length !== width ||
      amount.length !== 1
    )
      incompatible();
    const radians = (-amount[0] * Math.PI) / 180,
      c = Math.cos(radians),
      s = Math.sin(radians);
    const [x, y, z] = v;
    if (width === 2) return [x * c - y * s, x * s + y * c];
    const axis = input("axis") ?? [0, 1, 0];
    const length = Math.hypot(...axis);
    if (axis.length !== 3 || length === 0) incompatible();
    const [nx, ny, nz] = axis.map((a) => a / length);
    const along = (nx * x + ny * y + nz * z) * (1 - c);
    return [
      c * x + s * (ny * z - nz * y) + nx * along,
      c * y + s * (nz * x - nx * z) + ny * along,
      c * z + s * (nx * y - ny * x) + nz * along,
    ];
  }
  if (kind === "rgbtohsv" || kind === "hsvtorgb") {
    const color = input("in") ?? [0, 0, 0];
    if ((outputType && outputType !== "color3") || color.length !== 3)
      incompatible();
    if (kind === "hsvtorgb") {
      const [hue, saturation, value] = color;
      if (saturation < 0.0001) return [value, value, value];
      const sector = (hue - Math.floor(hue)) * 6;
      return [0, 4, 2].map((offset) => {
        const ramp = Math.abs(((sector + offset) % 6) - 3) - 1;
        return value * (1 + saturation * (Math.max(0, Math.min(1, ramp)) - 1));
      });
    }
    const [red, green, blue] = color;
    const value = Math.max(red, green, blue);
    const chroma = value - Math.min(red, green, blue);
    if (value <= 0 || chroma === 0) return [0, 0, value];
    let sector: number;
    if (value === red) sector = (green - blue) / chroma;
    else if (value === green) sector = 2 + (blue - red) / chroma;
    else sector = 4 + (red - green) / chroma;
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
