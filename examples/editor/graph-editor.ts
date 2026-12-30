import type { ShaderGraph } from "fourJS/materials";
import { action, ui } from "./controls.ts";
import { graphPresets, initialGraph, readNodeGraph } from "./node-graphs.js";
import { options } from "./widgets.ts";

function format(graph: ShaderGraph) {
  // Keep a node per line so array indices are easy to trace while editing.
  const lines = graph.nodes.map((n) => "    " + JSON.stringify(n));
  return [
    "{",
    '  "domain": "surface",',
    '  "color": ' + graph.color + ",",
    ...(graph.positionOffset === undefined
      ? []
      : ['  "positionOffset": ' + graph.positionOffset + ","]),
    '  "nodes": [',
    lines.join(",\n"),
    "  ]",
    "}",
  ].join("\n");
}

/** Edit only typed, checked fourJS shader graphs. Source code is never evaluated. */
export function graphEditor(
  graph: ShaderGraph | undefined,
  apply: (graph: ShaderGraph) => void,
) {
  const dialog = ui("dialog", "script-dialog");
  const title = ui("h2", "", "Node material");
  dialog.ariaLabel = title.textContent;
  const editor = ui("textarea");
  editor.ariaLabel = "Shader graph JSON";
  editor.translate = false;
  editor.spellcheck = false;
  editor.wrap = "off";
  editor.maxLength = 32768;
  Object.assign(editor.style, {
    width: "100%",
    height: "min(41dvh,390px)",
    font: "13px/1.6 monospace",
    padding: "12px",
    background: "#171724",
    color: "#edf0fd",
  });
  const status = ui("p");
  status.setAttribute("role", "status");
  const presets = { Current: graph ?? initialGraph, ...graphPresets };
  const preset = options(
    "Preset",
    "Current",
    Object.keys(presets) as (keyof typeof presets)[],
    (key) => load(presets[key]),
  );
  function load(next: ShaderGraph) {
    editor.value = format(next);
    editor.scrollTop = editor.scrollLeft = 0;
    status.className = "";
    status.textContent = next.nodes.length + " nodes";
  }
  load(presets.Current);
  editor.oninput = () => {
    status.textContent = "Changes have not been applied.";
    status.className = "";
  };
  function validate() {
    try {
      if (editor.value.length > 32768)
        throw Error("Use at most 32,768 characters.");
      const json: unknown = JSON.parse(editor.value);
      const result = readNodeGraph(json);
      status.className = "";
      status.textContent =
        "Valid surface graph · " + result.nodes.length + " nodes";
      return result;
    } catch (error) {
      status.className = "script-message";
      status.textContent =
        error instanceof Error ? error.message : "Invalid graph.";
    }
  }
  const tools = ui("div", "actions");
  tools.append(
    action("Cancel", () => dialog.close()),
    action("Validate", () => validate()),
    action("Apply graph", () => {
      const value = validate();
      if (value) {
        apply(value);
        dialog.close();
      }
    }),
  );
  dialog.append(
    title,
    ui(
      "p",
      "",
      "Edit native fourJS graph JSON. Node indices start at zero. Each node may reference earlier nodes. Color must be vec4 and the optional positionOffset must be vec3.",
    ),
    preset,
    editor,
    ui(
      "p",
      "",
      "Attributes include position and normal. Uniforms include tint (vec4), glow, sky, ground (vec3), rough, metal and exposure (float). Graphs apply in material and realistic views.",
    ),
    status,
    tools,
  );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
