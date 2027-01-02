import { action, notify, row, ui } from "./controls.js";
import { modifyGeometry, type GeometryTool } from "./geometry-modifiers.js";
import { toggle } from "./inspector.js";
import { geometryFields } from "./primitives.js";
import { checkCapacity, readItem } from "./project.js";
import type { Item, Session } from "./types.js";

/** Undoable vertex and topology tools for the object's Geometry section. */
export function geometryTools(session: Session, item: Item): HTMLElement {
  const tools = ui("div", "geometry-tools");
  function apply(tool: GeometryTool, value?: number) {
    try {
      const next = modifyGeometry(item, tool, value);
      readItem(next);
      checkCapacity(
        session.items.map((entry) => (entry.id === item.id ? next : entry)),
      );
      session.update(next, tool);
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Unable to edit geometry.",
      );
    }
  }
  const button = (tool: GeometryTool) => action(tool, () => apply(tool));
  const data = item.mesh;
  const triangles = !data?.mode || data.mode === "triangles";
  if (triangles)
    tools.append(
      row(
        "Show vertex normals",
        toggle("Show vertex normals", !!item.showNormals, (showNormals) => {
          session.update({ ...item, showNormals }, "Show vertex normals");
        }),
      ),
    );
  if (!data) {
    if (item.kind !== "Sprite" && geometryFields(item.kind).length) {
      const convert = button("Convert to mesh");
      convert.title =
        "Bake these settings into vertex buffers to edit the mesh. Undo restores the shape parameters.";
      tools.append(convert);
    }
    return tools;
  }

  if (data.morphs?.length) {
    tools.append(
      ui(
        "p",
        "",
        "Bake the current morph blend before changing the mesh attributes.",
      ),
    );
    return tools;
  }
  if (data.skin) {
    tools.append(
      ui(
        "p",
        "",
        "Mesh modifiers are unavailable while the skeleton is bound.",
      ),
    );
    return tools;
  }
  tools.append(button("Center geometry"));
  if (triangles) {
    const tangents = button("Compute vertex tangents");
    if (!data.uvs) {
      tangents.disabled = true;
      tangents.title = "Unwrap UVs before computing tangents.";
    }
    tools.append(button("Compute vertex normals"), tangents);
  }
  const count = (data.indices?.length ?? data.positions.length / 3) / 3;
  const operations: GeometryTool[] = [];
  if (data.indices) operations.push("Unroll vertices");
  operations.push("Merge vertices");
  if (triangles) {
    operations.push(
      "Creased normals",
      "Tessellate",
      "Unwrap UVs",
      "Unwrap UV1",
    );
    if (count > 1) operations.push("Simplify");
  }
  const modifier = ui("select");
  modifier.ariaLabel = "Modifier";
  for (const name of operations) modifier.append(new Option(name, name));
  const value = ui("input");
  value.type = "number";
  value.required = true;
  const label = ui("span");
  const parameter = ui("div", "row");
  parameter.append(label, value);
  const configured = () => {
    const settings: Partial<
      Record<GeometryTool, [string, number, number, number]>
    > = {
      "Merge vertices": ["Tolerance", 0.0001, 0, 1],
      "Creased normals": ["Angle (°)", 60, 0, 180],
      Tessellate: ["Max edge length", 0.25, 0.0001, 1e9],
      Simplify: ["Target triangles", Math.floor(count / 2), 1, count - 1],
    };
    const options = settings[modifier.value as GeometryTool];
    parameter.hidden = !options;
    if (options) {
      const [text, initial, min, max] = options;
      value.ariaLabel = label.textContent = text;
      value.min = String(min);
      value.max = String(max);
      value.step = modifier.value === "Simplify" ? "1" : "any";
      value.value = String(initial);
    }
  };
  modifier.onchange = configured;
  configured();
  tools.append(
    row("Modifier", modifier),
    parameter,
    action("Apply modifier", () => {
      if (!parameter.hidden && !value.reportValidity()) return;
      apply(
        modifier.value as GeometryTool,
        parameter.hidden ? undefined : value.valueAsNumber,
      );
    }),
  );
  return tools;
}
