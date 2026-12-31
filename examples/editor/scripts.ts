import { createEditor } from "fourJS/ui/editor";
import { action, ui } from "./controls.js";
import { registerEditorScriptIntelliSense } from "./script-intellisense.js";
import type { Item, Session } from "./types.js";
import "./scripts.css";

export { startScripts, type ScriptPlayback } from "./script-runtime.js";

type Script = NonNullable<Item["scripts"]>[number];

const starter = `function update(event) {
  this.rotation.y += event.delta / 1000;
}
`;

function editScript(script: Script, save: (next: Script) => void) {
  const dialog = ui("dialog", "script-dialog");
  dialog.setAttribute("aria-label", "JavaScript editor");
  const name = ui("input");
  name.type = "text";
  name.ariaLabel = "Script name";
  name.maxLength = 64;
  name.value = script.name;
  const host = ui("div", "script-code");
  const status = ui("div", "script-message");
  status.setAttribute("role", "alert");
  const buttons = ui("div", "actions");
  const apply = action("Save script", () => {
    const label = name.value.trim();
    const source = editor.getValue();
    if (!label) {
      status.textContent = "Give this script a name.";
      name.focus();
      return;
    }
    if (source.length > 65536) {
      status.textContent = "Use at most 65,536 characters.";
      return;
    }
    save({ name: label, source });
    dialog.close();
  });
  apply.className = "primary";
  buttons.append(
    action("Cancel", () => dialog.close()),
    apply,
  );
  dialog.append(
    ui("h2", "", "JavaScript"),
    name,
    host,
    ui(
      "p",
      "",
      "Play and Render ask before running scripts. Use this.position, this.rotation (radians), this.scale and this.visible. Meshes expose this.material.color and this.material.opacity; lights expose this.intensity and this.color; cameras expose this.fov and this.zoom. Event time and delta are in milliseconds.",
    ),
    status,
    buttons,
  );
  document.body.append(dialog);
  dialog.showModal();
  const intelliSense = registerEditorScriptIntelliSense();
  const editor = createEditor(host, {
    language: "javascript",
    value: script.source,
    ariaLabel: "Script source",
    theme: "vs-dark",
    lineNumbers: "on",
    wordWrap: "on",
    tabSize: 2,
    minimap: { enabled: false },
  });
  const observer = new ResizeObserver(() =>
    editor.layout({ width: host.clientWidth, height: host.clientHeight }),
  );
  observer.observe(host);
  editor.layout({ width: host.clientWidth, height: host.clientHeight });
  editor.focus();
  dialog.onkeydown = (e) => {
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      apply.click();
    }
  };
  dialog.onclose = () => {
    observer.disconnect();
    intelliSense.dispose();
    editor.dispose();
    dialog.remove();
  };
}

/** Edit object scripts as undoable scene properties. Editing never executes the source. */
export function scriptsPanel(session: Session, item: Item): HTMLElement {
  const panel = ui("section", "fields script-panel");
  const scripts = item.scripts ?? [];
  const commit = (scripts: Script[]) => session.update({ ...item, scripts });
  const head = ui("div", "heading");
  const add = action(
    "New script",
    () => {
      editScript(
        { name: "Script " + String(scripts.length + 1), source: starter },
        (script) => commit([...scripts, script]),
      );
    },
    "plus",
    true,
  );
  add.disabled = scripts.length >= 8;
  head.append(ui("h2", "", "Scripts"), add);
  panel.append(head);
  scripts.forEach(({ name, source }, i) => {
    const line = ui("div", "script-line");
    const edit = action(
      "Edit " + name,
      () => {
        editScript({ name, source }, (next) =>
          commit(scripts.map((s, index) => (index === i ? next : s))),
        );
      },
      "edit",
    );
    edit.append(ui("span", "", name));
    const remove = action(
      "Remove " + name,
      () => commit(scripts.filter((_, index) => index !== i)),
      "trash",
    );
    line.append(edit, remove);
    panel.append(line);
  });
  return panel;
}
