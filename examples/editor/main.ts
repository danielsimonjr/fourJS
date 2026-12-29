import { OptionGroup, mountUI } from "fourJS/ui";
import { SceneEditorSession } from "fourJS/ui/editor";
import {
  action,
  byId,
  dropdown,
  icon,
  input,
  notify,
  row,
  ui,
  type Entry,
} from "./controls.ts";
import { inspector, toggle, tree } from "./inspector.ts";
import {
  checkCapacity,
  load,
  maxBytes,
  newId,
  object,
  sample,
  save,
  storageKey,
  type Project,
} from "./project.ts";
import { primitives, type Item, type Tool, type Vec } from "./types.ts";
import type { createViewport } from "./viewport.ts";

type Viewport = Awaited<ReturnType<typeof createViewport>>;
type Direction = Parameters<Viewport["view"]>[0];
let viewport: Viewport | undefined;
let tool: Tool = "select";
let grid = true;
let autosave = true;
let initial = sample();
const preference = storageKey + ".autosave";
try {
  autosave = localStorage.getItem(preference) !== "off";
  const stored = autosave && localStorage.getItem(storageKey);
  if (stored) initial = load(stored);
} catch {
  autosave = false;
  notify(
    "Local project unavailable. Open a saved JSON file or start a new scene.",
  );
}
const session = new SceneEditorSession<Item>(initial);

const status = byId("status");
function persist() {
  try {
    if (autosave) localStorage.setItem(storageKey, save(session));
    status.replaceChildren(
      ...(autosave ? [icon("saved", 22), "Saved"] : ["Unsaved"]),
    );
    status.title = autosave ? "Saved in this browser" : "Local autosave is off";
  } catch {
    status.textContent = "Unsaved";
    status.title = "Browser storage unavailable. Use Save project.";
  }
}

const dialog = document.querySelector("dialog")!;
byId("cancel").onclick = () => dialog.close("cancel");
function promptProject() {
  const field = input("Project name", "text", session.name, () => {});
  field.maxLength = 64;
  field.onkeydown = null;
  byId("dialog-title").textContent = "Rename project";
  byId("content").replaceChildren(field);
  dialog.onclose = () => {
    const name = field.value.trim();
    if (dialog.returnValue === "ok" && name) session.rename(name);
  };
  dialog.returnValue = "";
  dialog.showModal();
  field.focus();
  field.select();
}

function help() {
  byId("dialog-title").textContent = "Using the editor";
  const content = byId("content");
  content.replaceChildren();
  for (const [description, keys] of [
    ["Orbit the scene", "Drag"],
    ["Pan", "Right drag"],
    ["Zoom", "Scroll or pinch"],
    ["Select · Move · Rotate · Scale", "Q · W · E · R"],
    ["Focus selection", "F"],
    ["Toggle grid", "G"],
    ["Duplicate", "Ctrl / ⌘ D"],
    ["Undo · Redo", "Ctrl / ⌘ Z · ⇧ Z"],
    ["Save project", "Ctrl / ⌘ S"],
  ]) {
    const line = ui("div", "shortcut");
    line.append(description, ui("kbd", "", keys));
    content.append(line);
  }
  content.append(
    ui(
      "p",
      "",
      "Projects autosave in this browser by default. Save a JSON file to reopen a project on another device. GLB files contain visible meshes for use in other 3D tools.",
    ),
  );
  dialog.onclose = null;
  dialog.showModal();
}

function download(blob: Blob, suffix: string) {
  const url = URL.createObjectURL(blob);
  const link = ui("a");
  link.href = url;
  link.download =
    (session.name.replace(/[^a-z0-9_-]+/gi, "-") || "scene") + "." + suffix;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function saveFile() {
  download(new Blob([save(session)], { type: "application/json" }), "json");
}

async function exportScene(format: "glb" | "png") {
  if (!viewport) {
    notify("The 3D viewport is unavailable.");
    return;
  }
  try {
    if (format === "glb" && !session.items.some((item) => item.visible))
      throw Error("Show an object before exporting a model.");
    const data =
      format === "png"
        ? await viewport.png()
        : new Blob([viewport.glb()], { type: "model/gltf-binary" });
    download(data, format);
  } catch (e) {
    notify(e instanceof Error ? e.message : "Could not export this scene.");
  }
}

function replace(project: Project) {
  tabs.selected = "Scene";
  session.replace(project);
  setTool("select");
  cameraView("Perspective");
}
async function openFile(file: File) {
  try {
    if (file.size > maxBytes)
      throw Error("Project files must be 256 KB or smaller.");
    replace(load(await file.text()));
  } catch (e) {
    notify(
      e instanceof Error && !(e instanceof SyntaxError)
        ? e.message
        : "Choose a valid fourJS editor JSON file.",
    );
  }
}
const picker = byId<HTMLInputElement>("file");
picker.onchange = () => {
  const file = picker.files?.[0];
  if (file) void openFile(file);
  picker.value = "";
};
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files[0];
  if (file) void openFile(file);
});

function add(item: Item) {
  try {
    checkCapacity([...session.items, item]);
  } catch (e) {
    if (e instanceof Error) notify(e.message);
    return;
  }
  const names = new Set(session.items.map((it) => it.name));
  const base = item.name;
  for (let i = 2; names.has(item.name); i++) {
    item.name = base.slice(0, 60) + " " + i;
  }
  tabs.selected = "Scene";
  session.add(item);
  setTool("translate");
}
function duplicate() {
  const it = session.selected;
  if (it) {
    const [x, y, z] = it.position;
    add({
      ...it,
      id: newId(),
      name: it.name.slice(0, 59) + " copy",
      position: [Math.min(10000, x + 0.8), y, z],
    });
  }
}
function remove() {
  if (session.selected) session.remove(session.selected.id);
}
function undo() {
  session.undo();
}
function redo() {
  session.redo();
}
function sync(preview?: Item) {
  viewport?.sync(
    session.items.map((item) => (item.id === preview?.id ? preview : item)),
    session.selected?.id ?? null,
    tool,
    grid,
  );
}
const tools = new Map<Tool, HTMLButtonElement>();
function setTool(mode: Tool) {
  tool = mode;
  for (const [key, button] of tools)
    button.setAttribute("aria-pressed", String(tool === key));
  sync();
}
function toggleGrid() {
  grid = !grid;
  gridButton.setAttribute("aria-pressed", String(grid));
  gridSetting.checked = grid;
  sync();
}
function cameraView(direction: Direction) {
  viewport?.view(direction);
}
const focus = () => cameraView("Focus");
const fileMenu = (): Entry[] => [
  ["New scene", () => replace({ name: "Untitled", items: [] })],
  ["Open project…", () => picker.click(), "Ctrl O"],
  ["Save project", saveFile, "Ctrl S"],
  ["Rename project…", promptProject],
  null,
  ["Load Lunar Rover", () => replace(sample())],
];
const editMenu = (): Entry[] => [
  ["Undo", undo, "Ctrl Z", !session.canUndo],
  ["Redo", redo, "Ctrl ⇧ Z", !session.canRedo],
  null,
  ["Duplicate", duplicate, "Ctrl D", !session.selected],
  ["Delete", remove, "Del", !session.selected],
];
const addMenu = (): Entry[] =>
  primitives.map((kind) => [
    kind,
    () => {
      const rover = session.items.some((it) => it.kind === "Body");
      const item = object(kind, [0, kind === "Plane" ? 0 : 0.65, 0]);
      // Keep distinct shapes selectable even after deletions and mixed additions.
      const columns = rover ? [2.4, -2.4] : [0, 1.4, -1.4, 2.8, -2.8];
      for (let i = 0; ; i++) {
        const x = columns[i % columns.length];
        const depth = Math.floor(i / columns.length);
        const z = (depth % 2 === 0 ? 1 : -1) * Math.ceil(depth / 2) * 1.4;
        if (
          session.items.every(
            ({ position: [px, , pz] }) => Math.hypot(x - px, z - pz) >= 1.25,
          )
        ) {
          item.position = [x, item.position[1], z];
          break;
        }
      }
      add(item);
    },
  ]);
const views: Direction[] = [
  "Perspective",
  "Front",
  "Right",
  "Top",
  "Back",
  "Left",
  "Bottom",
];
const cameraMenu = (): Entry[] =>
  views.map((direction) => [direction, () => cameraView(direction)]);
const viewMenu = (): Entry[] => [
  ["Focus selection", focus, "F"],
  [grid ? "Hide grid" : "Show grid", toggleGrid, "G"],
  null,
  ...cameraMenu(),
];
const helpMenu = (): Entry[] => [
  ["Controls & shortcuts", help, "?"],
  ["fourJS documentation", () => window.open("../api/", "_blank", "noopener")],
];
const exportMenu = (): Entry[] => [
  ["3D model (.glb)", () => void exportScene("glb")],
  ["Viewport image (.png)", () => void exportScene("png")],
  ["Project (.json)", saveFile],
];
const nav = document.querySelector("nav")!;
nav.append(
  dropdown("File", fileMenu),
  dropdown("Edit", editMenu),
  dropdown("Add", addMenu),
  dropdown("View", viewMenu),
  dropdown("Help", helpMenu),
  dropdown(
    "Menu",
    () => [
      ...fileMenu(),
      null,
      ...editMenu(),
      null,
      ...viewMenu(),
      null,
      ...helpMenu(),
    ],
    "menu",
    false,
    false,
  ),
);
const back = action("Undo", undo, "undo");
const forward = action("Redo", redo, "redo");
byId("history").append(back, forward);
const title = byId("title");
title.onclick = promptProject;
title.append(icon("edit", 15));
byId("exports").append(dropdown("Export", exportMenu, "download"));
byId("camera").append(dropdown("Perspective", cameraMenu, "cube"));
const toolbar = byId("tools");
for (const [key, label] of [
  ["select", "Select (Q)"],
  ["translate", "Move (W)"],
  ["rotate", "Rotate (E)"],
  ["scale", "Scale (R)"],
] as const) {
  const button = action(label, () => setTool(key), key);
  tools.set(key, button);
  toolbar.append(button);
}
const gridButton = action("Toggle grid (G)", toggleGrid, "grid");
gridButton.setAttribute("aria-pressed", "true");
toolbar.append(
  ui("hr"),
  gridButton,
  action("Focus selection (F)", focus, "focus"),
);

const axes = ["X", "Y", "Z"].map((letter, i) => {
  const direction = (["Right", "Top", "Front"] as const)[i];
  const button = action(direction + " view", () => cameraView(direction));
  button.textContent = letter;
  button.className = letter;
  const line = ui("div", letter);
  byId("compass").append(line, button);
  return { line, button };
});
function compass(vectors: Vec[]) {
  vectors.forEach(([x, y, z], i) => {
    const { line, button } = axes[i];
    const angle = Math.atan2(-y, x);
    const radius = Math.hypot(x, y);
    line.style.transform = "rotate(" + angle + "rad) scaleX(" + radius + ")";
    button.style.left = 50 + 39 * x + "%";
    button.style.top = 50 - 39 * y + "%";
    button.style.zIndex = String(Math.round(10 + 5 * z));
  });
}
for (const label of ["Orbit", "Pan", "Zoom"]) {
  const hint = ui("span");
  hint.prepend(icon("mouse", 16), label);
  byId("hints").append(hint);
}
const counts = ["Objects", "Vertices", "Triangles"].map((label) => {
  const line = ui("span");
  const value = ui("span");
  line.append(label + " ", value);
  byId("stats").append(line);
  return value;
});

const tabs = new OptionGroup({
  options: ["Scene", "Project", "Settings"],
  role: "tablist",
  selected: "Scene",
  onChange: (value) => {
    for (const pane of byId("panels").children) {
      if (pane instanceof HTMLElement)
        pane.hidden = pane.id !== value.toLowerCase();
    }
  },
});
mountUI(tabs, byId("tabs"), { styles: false });
const project = byId("project");
const projectName = action("Rename", promptProject, "edit", true);
project.append(
  ui("h2", "", "Project"),
  row("Name", projectName),
  ui(
    "p",
    "",
    "Use JSON to reopen your editable scene. Export a GLB to share a 3D model or a PNG to capture the viewport.",
  ),
  action("Save project", saveFile, "download", true),
  action("Open project…", () => picker.click()),
  action("Load Lunar Rover", () => replace(sample())),
);
const gridSetting = toggle("Show grid", true, toggleGrid);
const saveSetting = toggle("Autosave", autosave, (enabled) => {
  autosave = enabled;
  try {
    localStorage.setItem(preference, enabled ? "on" : "off");
  } catch {
    notify("Could not save this preference.");
  }
  persist();
});
const showStats = toggle("Statistics", true, (checked) => {
  byId("stats").hidden = !checked;
});
byId("settings").append(
  ui("h2", "", "Settings"),
  row("Autosave", saveSetting),
  ui(
    "p",
    "",
    "Automatically save and restore your last scene in this browser.",
  ),
  row("Show grid", gridSetting),
  row("Statistics", showStats),
  action("Reset camera", () => cameraView("Perspective"), "reset", true),
);

const refreshTree = tree(
  session,
  dropdown("Add object", addMenu, "plus", false, false),
  focus,
);
const refreshInspector = inspector(session, duplicate, remove, sync);
function refresh() {
  back.disabled = !session.canUndo;
  forward.disabled = !session.canRedo;
  title.querySelector("span")!.textContent = session.name;
  projectName.replaceChildren(icon("edit", 15), session.name);
  document.title = session.name + " · fourJS Editor";
  refreshTree();
  refreshInspector(session.selected);
  sync();
  persist();
}
session.onDidChange(refresh);
setTool("select");
refresh();

document.addEventListener("keydown", (event) => {
  if (
    event.defaultPrevented ||
    event.altKey ||
    dialog.open ||
    document.querySelector(".menu") ||
    event.target instanceof HTMLInputElement
  )
    return;
  const key = event.key.toLowerCase();
  const commands: Record<string, () => void> =
    event.ctrlKey || event.metaKey
      ? {
          z: event.shiftKey ? redo : undo,
          y: redo,
          s: saveFile,
          o: () => picker.click(),
          d: duplicate,
        }
      : {
          q: () => setTool("select"),
          w: () => setTool("translate"),
          e: () => setTool("rotate"),
          r: () => setTool("scale"),
          f: focus,
          g: toggleGrid,
          delete: remove,
          backspace: remove,
          escape: () => setTool("select"),
          "?": help,
        };
  if (Object.hasOwn(commands, key)) {
    event.preventDefault();
    commands[key]();
  }
});

async function initialize() {
  try {
    const { createViewport: mountViewport } = await import("./viewport.ts");
    viewport = await mountViewport(document.querySelector("canvas")!, {
      select(id) {
        session.select(id);
        if (id) tabs.selected = "Scene";
      },
      transform(next, final) {
        const clamp = (values: Vec, min: number, max: number) =>
          values.map((n) => Math.min(max, Math.max(min, n))) as Vec;
        if (final)
          session.update({
            ...next,
            scale: clamp(next.scale, 0.001, 1000),
            position: clamp(next.position, -10000, 10000),
          });
        else refreshInspector(next);
      },
      axes: compass,
      stats(...values) {
        values.forEach((value, i) => {
          counts[i].textContent = value.toLocaleString("en-US");
        });
      },
    });
    sync();
    document.body.dataset.ready = "true";
  } catch (error) {
    console.error(error);
    const message = byId("fallback");
    message.textContent =
      "The 3D viewport needs WebGL 2. Enable hardware acceleration and reload. You can still edit and save your project here.";
    message.hidden = false;
  }
}
void initialize();
