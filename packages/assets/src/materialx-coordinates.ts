import type { MaterialXExpression } from "./materialx-expression.js";
import { modelError } from "./model-package.js";

const portNames = {
  heighttonormal: ["in", "scale", "texcoord"],
  ramplr: ["valuel", "valuer", "texcoord"],
  ramptb: ["valueb", "valuet", "texcoord"],
  ramp4: ["valuetl", "valuetr", "valuebl", "valuebr", "texcoord"],
  splitlr: ["valuel", "valuer", "texcoord", "center"],
  splittb: ["valueb", "valuet", "texcoord", "center"],
  place2d: ["texcoord", "pivot", "scale", "rotate", "offset", "operationorder"],
} as const;

/** Procedural coordinate operations retained through MaterialX unlit graph construction. */
type MaterialXCoordinateOperator = keyof typeof portNames;

/** Restores typed node-definition defaults, including UV0 for ramp and split coordinates. */
export function materialXCoordinates(
  kind: string,
  outputType: string | undefined,
  read: (name: string) => MaterialXExpression | undefined,
): MaterialXExpression | undefined {
  if (!Object.hasOwn(portNames, kind)) return;
  const operator = kind as MaterialXCoordinateOperator;
  const components =
    operator === "place2d"
      ? 2
      : outputType === "float"
        ? 1
        : Number(/^(?:vector|color)([234])$/.exec(outputType ?? "")?.[1]);
  if (
    !components ||
    (operator === "heighttonormal" && outputType !== "vector3") ||
    (operator === "place2d" && outputType !== "vector2")
  )
    return modelError("materialx", "Invalid MaterialX procedural output type.");
  const inputs = portNames[operator].map((name) => {
    const pair =
      ["texcoord", "pivot", "offset"].includes(name) ||
      (operator === "place2d" && name === "scale");
    const width = pair ? 2 : name.startsWith("value") ? components : 1;
    const authored = read(name);
    if (authored) {
      if (authored.components !== width)
        return modelError("materialx", "Invalid MaterialX " + name + " width.");
      return authored;
    }
    if (name === "texcoord" && operator !== "place2d")
      return { kind: "uv", components: 2, index: 0 } as const;
    const fill = name === "scale" ? 1 : name === "center" ? 0.5 : 0;
    return {
      kind: "constant",
      components: width,
      value: Array<number>(width).fill(fill),
    } as const;
  });
  return { kind: "coordinate", operator, components, inputs };
}
