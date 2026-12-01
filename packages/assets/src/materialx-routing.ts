import { modelError } from "./model-package.js";

type Numeric = readonly number[];

// Each entry gives the number of indices and the number of components returned per index.
const extractShapes = new Map<string, readonly [number, number]>([
  ["vector2", [2, 1]],
  ["vector3", [3, 1]],
  ["color3", [3, 1]],
  ["vector4", [4, 1]],
  ["color4", [4, 1]],
  ["matrix33", [3, 3]],
  ["matrix44", [4, 4]],
]);

const typeByComponentCount = new Map<number, string>([
  [2, "vector2"],
  [3, "vector3"],
  [4, "vector4"],
  [9, "matrix33"],
  [16, "matrix44"],
]);

function invalid(detail: string): never {
  return modelError("materialx", "Invalid MaterialX " + detail + ".");
}

function zeros(size: number): number[] {
  return Array<number>(size).fill(0);
}

/** Resolves a named scalar channel on a constant MaterialX color or vector. */
export function materialXChannel(value: Numeric, output: string): Numeric {
  const channel = /^out([xyzwrgba])$/.exec(output)?.[1];
  const index = channel ? "xyzwrgba".indexOf(channel) % 4 : -1;
  if (
    index < 0 ||
    value.length < 2 ||
    value.length > 4 ||
    index >= value.length
  )
    invalid("channel " + output);
  return [value[index]];
}

/** Evaluates channel packing, unpacking and vector or matrix indexing for constant inputs. */
export function materialXRouting(
  kind: string,
  outputType: string | undefined,
  definition: string | undefined,
  sourceType: string | undefined,
  input: (name: string) => Numeric | undefined,
): Numeric | undefined {
  if (kind === "extract") {
    const source = input("in");
    const index = input("index") ?? [0];
    // Matrix extract returns one column. MaterialX serializes columns consecutively.
    const type = sourceType ?? definition?.replace(/^ND_extract_/, "");
    const fallback =
      outputType === "vector3"
        ? "matrix33"
        : outputType === "vector4"
          ? "matrix44"
          : "vector4";
    const resolved =
      type ?? (source ? typeByComponentCount.get(source.length) : fallback);
    const shape = resolved && extractShapes.get(resolved);
    if (!shape) invalid("extract source type");
    const [width, column] = shape;
    if (
      (source && source.length !== width * column) ||
      (outputType &&
        outputType !== (column === 1 ? "float" : "vector" + column)) ||
      index.length !== 1 ||
      !Number.isInteger(index[0]) ||
      index[0] < 0 ||
      index[0] >= width
    )
      invalid("extract input or index");
    return (
      source?.slice(index[0] * column, (index[0] + 1) * column) ?? zeros(column)
    );
  }

  const separate = /^separate([234])$/.exec(kind);
  if (separate) {
    const width = Number(separate[1]);
    const value = input("in") ?? zeros(width);
    if (value.length !== width) invalid(kind + " input");
    return value;
  }

  const combine = /^combine([234])$/.exec(kind);
  if (!combine) return;
  const count = Number(combine[1]);
  const inputs = Array.from({ length: count }, (_, i) => input("in" + (i + 1)));
  const declared = outputType && extractShapes.get(outputType)?.[0];
  const packed =
    count === 2 &&
    (declared === 4 ||
      definition?.startsWith("ND_combine2_vector4") ||
      definition === "ND_combine2_color4CF" ||
      inputs.some((v) => v && v.length > 1));
  let widths = Array<number>(count).fill(1);
  if (packed) {
    const paired =
      definition === "ND_combine2_vector4VV" ||
      (outputType !== "color4" &&
        definition !== "ND_combine2_vector4VF" &&
        (inputs[0]?.length === 2 || inputs[1]?.length === 2));
    widths = paired ? [2, 2] : [3, 1];
  }
  if (
    (outputType &&
      (outputType.startsWith("matrix") || declared !== (packed ? 4 : count))) ||
    inputs.some((value, i) => value && value.length !== widths[i])
  )
    invalid(kind + " component counts");
  return inputs.flatMap((value, i) => value ?? zeros(widths[i]));
}
