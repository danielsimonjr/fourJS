import { layerExportNotice } from "./clip-layers.js";
import { droppedFiles, folderFiles, inCollection } from "./model-folders.ts";
import { readResource } from "./resources.ts";
import { rendererOptions } from "./world-controls.ts";
import { resizer } from "./resize.ts";
import { fontLicenseUrl } from "./primitives.ts";
import { installLanguage } from "./languages.ts";
import { OptionGroup, mountUI } from "fourJS/ui";
import {
  action,
  byId,
  dropdown,
  icon,
  input,
  notify,
  ui,
  type Entry,
} from "./controls.ts";
import { inspector, toggle } from "./inspector.ts";
import { tree } from "./outliner.ts";
import { properties } from "./properties.ts";
import { hierarchy, uniqueName } from "./hierarchy.ts";
import {
  checkCapacity,
  load,
  maxBytes,
  object,
  sample,
  save,
  type Project,
} from "./project.ts";
import {
  initialSettings,
  cameras,
  lights,
  primitives,
  type EditorSettings,
  type Item,
  type Kind,
  type Tool,
  type Vec,
} from "./types.ts";
import { openSession, preference, remember } from "./preferences.ts";
import { bindings, panels } from "./panels.ts";
import { timeline } from "./timeline.ts";
import { animationTracks } from "./animation-tracks.ts";
import { templates } from "./templates.ts";
import {
  exportExtensions,
  exportModel,
  importModels,
  openProject,
  modelExtensions,
} from "./formats.ts";
import { renderDialog } from "./render-dialog.ts";
import { publish } from "./publish.ts";
import type { createViewport } from "./viewport.ts";

type Viewport = Awaited<ReturnType<typeof createViewport>>;
type Direction = Parameters<Viewport["view"]>[0];
let viewport: Viewport | undefined;
let tool: Tool = "select";
let grid = preference("grid", "on") !== "off";
const embedded = location.pathname.endsWith("/edit.html");
if (embedded) {
  const brand = byId<HTMLAnchorElement>("brand");
  brand.href = "./";
  brand.title = "Back to player";
}
const storage = await openSession();
const { session } = storage;
const settings = () => session.settings ?? initialSettings;
const configure = (patch: Partial<EditorSettings>) =>
  session.configure({ ...settings(), ...patch }, "Viewport settings");
const edit = hierarchy(session, refresh);
const { remove, duplicate } = edit;
const fail = (e: unknown) => notify(e instanceof Error ? e.message : String(e));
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
    [
      "Select · Move · Rotate · Scale",
      [
        shortcuts.keys.Select,
        shortcuts.keys.Move,
        shortcuts.keys.Rotate,
        shortcuts.keys.Scale,
      ]
        .join(" · ")
        .toUpperCase(),
    ],
    ["Play", shortcuts.keys.Play.toUpperCase()],
    ["Set keyframe", shortcuts.keys.Keyframe.toUpperCase()],
    ["Extend selection", "Ctrl / ⌘ click"],
    ["Group · Ungroup", "Ctrl / ⌘ G · ⇧ G"],
    ["Focus selection", shortcuts.keys.Focus.toUpperCase()],
    ["Toggle grid", shortcuts.keys.Grid.toUpperCase()],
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
      embedded
        ? "Use Save project to keep your changes. Reloading this page restores the published scene."
        : "Projects autosave in this browser by default. Save a JSON file to reopen a project on another device. GLB files contain visible meshes for use in other 3D tools.",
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
  try {
    download(new Blob([save(session)], { type: "application/json" }), "json");
  } catch (error) {
    fail(error);
  }
}

async function exportScene(format: string, bakeLayers = false) {
  if (!viewport) return notify("The 3D viewport is unavailable.");
  try {
    if (
      format !== "png" &&
      format !== "json" &&
      !session.items.some((item) => item.visible)
    )
      throw Error("Show an object before exporting a model.");
    if (format === "drc") {
      const item = session.selected;
      if (!item) throw Error("Select a triangle mesh to export.");
      const { dracoFile } = await import("./draco-codec.ts");
      download(await dracoFile(item), "drc");
      return;
    }
    await viewport.ready();
    if (format === "png") {
      download(await viewport.png(), format);
      return;
    }
    const animation = ["gltf", "glb", "usdz", "json"].includes(format);
    // Do not imprint a layer on the model's rest transform or visibility.
    const restore = animation && (bakeLayers || player.mixed());
    try {
      if (restore) show([...session.items]);
      const data = viewport.withScene(
        (scene) =>
          exportModel(
            scene,
            bakeLayers ? format + "-baked" : format,
            session.items,
            format === "obj" || format === "obj-mtl"
              ? session.selected?.id
              : undefined,
            settings().clips,
            { ...settings(), sceneName: session.name },
            viewport?.worldTexture,
          ),
        animation,
      );
      download(
        data,
        format === "json"
          ? "object.json"
          : format === "obj-mtl"
            ? "obj.zip"
            : format.split("-")[0],
      );
      if (bakeLayers)
        notify(
          "Baked motion and morph weights. Visibility, color and opacity use the static scene.",
        );
      else if (
        animation &&
        settings().clips?.some((clip) => clip.layers?.length)
      )
        notify(layerExportNotice);
    } finally {
      if (restore) sync();
    }
  } catch (e) {
    fail(e);
  }
}
function publishScene() {
  notify("Preparing the website…");
  void publish(session).then((blob) => {
    download(blob, "zip");
    notify("Extract the ZIP and serve the folder over HTTP.");
  }, fail);
}
function render(format: "image" | "video") {
  if (!viewport) return notify("The 3D viewport is unavailable.");
  player.pause();
  renderDialog(viewport, session, format, download, sync, player.time());
}
function replace(project: Project) {
  tabs.selected = "Scene";
  edit.clear();
  player.stop();
  session.replace({
    ...project,
    settings: project.settings ?? initialSettings,
  });
  setTool("select");
  viewport?.view("Perspective");
}
async function openFile(files: File[]) {
  const before = session.items;
  try {
    const project = await openProject(files);
    if (session.items !== before)
      throw Error("The scene changed while the file opened. Open it again.");
    replace(project);
  } catch (e) {
    if (e instanceof SyntaxError)
      throw Error("Choose a valid fourJS editor JSON file.");
    throw e;
  }
}
const picker = byId<HTMLInputElement>("file");
picker.onchange = () => {
  const files = Array.from(picker.files ?? []);
  picker.value = "";
  if (files.length) void openFile(files).catch(fail);
};
const models = ui("input");
models.type = "file";
models.id = "models";
models.multiple = true;
models.hidden = true;
models.accept = [
  ...modelExtensions,
  "bin",
  "mtl",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "dat",
  "ktx2",
  "bmp",
  "gif",
  "tga",
]
  .map((ext) => "." + ext)
  .join(",");
document.body.append(models);
async function importScene(
  selection: File[] | Promise<File[]>,
  allowProject = false,
) {
  const before = session.items;
  function ensureCurrent() {
    if (session.items !== before)
      throw Error(
        "The scene changed during import. Try importing the model again.",
      );
  }
  const files = await selection;
  if (!files.length) return;
  ensureCurrent();
  let geometry: Item | undefined;
  if (
    files.length === 1 &&
    !inCollection(files[0]) &&
    files[0].name.toLowerCase().endsWith(".json") &&
    files[0].size <= maxBytes
  ) {
    const source = await files[0].text();
    ensureCurrent();
    const data: unknown = JSON.parse(source);
    if (
      allowProject &&
      (data as { format?: unknown } | null)?.format === "fourJS.scene-editor"
    ) {
      replace(load(source));
      return;
    }
    const result = readResource(data, session);
    if (result === true) return;
    geometry = result;
  }
  const existingClips = settings().clips;
  const clips = [...(existingClips ?? [])];
  const items = geometry ? [geometry] : await importModels(files, clips);
  ensureCurrent();
  if (!items.length) throw Error("No supported scene objects were found.");
  const names = new Set(session.items.map((it) => it.name));
  for (const item of items) item.name = uniqueName(item.name, names);
  const combined = [...session.items, ...items];
  const duration = Math.max(
    settings().duration,
    ...items.map((it) => it.keyframes?.at(-1)?.time ?? 0),
    ...clips.map((clip) => clip.end),
  );
  const next = { ...settings(), duration };
  if (clips.length > (existingClips?.length ?? 0)) {
    if (existingClips !== next.clips)
      throw Error(
        "Clips changed during import. Try importing the model again.",
      );
    next.clips = clips;
  }
  // Check the serialized byte limit before mutating the active session.
  save({ name: session.name, items: combined, settings: next });
  tabs.selected = "Scene";
  edit.apply(
    combined,
    items[0].id,
    "Import " + files[0].name.slice(0, 64),
    next,
  );
  cameraView("Focus");
}
models.onchange = () => {
  const files = Array.from(models.files ?? []);
  models.value = "";
  void importScene(files).catch(fail);
};
const folder = ui("input");
const folderActions: Entry[] = [];
if ("webkitdirectory" in folder) {
  folder.type = "file";
  folder.webkitdirectory = true;
  folder.multiple = true;
  folder.hidden = true;
  folder.onchange = () => {
    try {
      if (folder.files) void importScene(folderFiles(folder.files)).catch(fail);
    } catch (error) {
      fail(error);
    } finally {
      folder.value = "";
    }
  };
  document.body.append(folder);
  folderActions.push(["Import model folder…", () => folder.click()]);
}
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer)
    void importScene(droppedFiles(e.dataTransfer), true).catch(fail);
});
function add(kind: Kind) {
  const lamp = kind.endsWith(" Light"),
    lens = kind.endsWith(" Camera");
  const item = object(
    kind,
    lens
      ? [0, 1, 6]
      : lamp
        ? [2, 4, 3]
        : [0, kind === "Plane" || kind === "Group" ? 0 : 0.65, 0],
    lamp ? "#ffffff" : "#8054e8",
  );
  if (!lamp && !lens && kind !== "Group") {
    const columns = session.items.some((it) => it.kind === "Body")
      ? [2.4, -2.4]
      : [0, 1.4, -1.4, 2.8, -2.8];
    for (let i = 0; ; i++) {
      const x = columns[i % columns.length],
        depth = Math.floor(i / columns.length);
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
  }
  try {
    checkCapacity([...session.items, item]);
  } catch (e) {
    fail(e);
    return;
  }
  item.name = uniqueName(
    item.name,
    new Set(session.items.map((it) => it.name)),
  );
  edit.clear();
  tabs.selected = "Scene";
  session.add(item, "Add " + kind);
  setTool("translate");
}
function jump(index: number) {
  edit.clear();
  session.goTo(index);
}
function undo() {
  if (session.canUndo) jump(session.historyIndex - 1);
}
function redo() {
  if (session.canRedo) jump(session.historyIndex + 1);
}
function show(items: Item[], playing = false) {
  const s = settings();
  viewport?.sync(
    items,
    playing ? null : (session.selected?.id ?? null),
    playing || player.mixed() ? "select" : tool,
    grid && !playing,
    playing ? { ...s, helpers: false } : s,
    playing || player.mixed() ? undefined : tracks.path(),
  );
}
function sync(preview?: Item) {
  show(
    session.items.map((it) =>
      it.id === preview?.id ? preview : player.current(it),
    ),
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
  remember("grid", grid ? "on" : "off");
  sync();
}
function cameraView(direction: Direction) {
  const s = settings();
  if (s.cameraId || (direction === "Perspective" && s.orthographic))
    configure({
      cameraId: null,
      orthographic: direction === "Perspective" ? false : s.orthographic,
    });
  viewport?.view(direction);
}
const activate = (cameraId: string) =>
  configure({ cameraId: cameraId || null });
const focus = () => cameraView("Focus");
const shortcuts = bindings(
  {
    Select: () => setTool("select"),
    Move: () => setTool("translate"),
    Rotate: () => setTool("rotate"),
    Scale: () => setTool("scale"),
    Focus: focus,
    Grid: toggleGrid,
    Keyframe: () => player.keyframe(),
    Play: () => player.toggle(),
    Delete: remove,
  },
  refreshTooltips,
);
function openPanel(tab: "Settings" | "Project", section: string) {
  tabs.selected = tab;
  const panel = byId<HTMLDetailsElement>(section);
  panel.open = true;
  panel.scrollIntoView({ block: "start" });
}
// Only the web app shell contributes platform-specific actions. The same
// editor module also runs in downloaded projects and the desktop application.
function appActions(): Entry[] {
  const entries: Entry[] = [];
  document.dispatchEvent(
    new CustomEvent("fourjs-app-menu", { detail: { entries, notify } }),
  );
  return entries;
}
const fileMenu = (): Entry[] => [
  ["New scene", () => replace({ name: "Untitled", items: [] })],
  ["Open project…", () => picker.click(), "Ctrl O"],
  ["Save project", saveFile, "Ctrl S"],
  ["Rename project…", promptProject],
  ["Import model…", () => models.click(), "Ctrl I"],
  ...folderActions,
  ["Publish website (.zip)", publishScene],
  ...appActions(),
  null,
  ["Load Lunar Rover", () => replace(sample())],
  ...templates.map(([name, make]): Entry => [
    "Load " + name,
    () => replace(make()),
  ]),
];
const editMenu = (): Entry[] => [
  ["Undo", undo, "Ctrl Z", !session.canUndo],
  ["Redo", redo, "Ctrl ⇧ Z", !session.canRedo],
  ["History…", () => openPanel("Settings", "revisions")],
  null,
  ["Select all", edit.all, "Ctrl A"],
  ["Copy", edit.copy, "Ctrl C", !session.selected],
  [
    "Cut",
    () => {
      edit.copy();
      remove();
    },
    "Ctrl X",
    !session.selected,
  ],
  ["Paste", edit.paste, "Ctrl V", !edit.canPaste()],
  ["Duplicate", duplicate, "Ctrl D", !session.selected],
  ["Group", edit.group, "Ctrl G", !session.selected],
  [
    "Ungroup",
    edit.ungroup,
    "Ctrl ⇧ G",
    session.selected?.kind !== "Group" || !!session.selected?.bone,
  ],
  [
    "Center",
    () => {
      if (!session.selected) return;
      const info = viewport?.geometryInfo(session.selected.id);
      if (!info) return notify("Select an object with visible geometry.");
      edit.center(info.min, info.max, player.time());
    },
    undefined,
    !session.selected || player.mixed(),
  ],
  ["Delete", remove, shortcuts.keys.Delete.toUpperCase(), !session.selected],
];
const addMenu = (): Entry[] =>
  [...primitives, "Group" as const, ...lights, ...cameras].map((kind) => [
    kind,
    () => add(kind),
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
const cameraMenu = (): Entry[] => [
  ["Perspective", () => cameraView("Perspective")],
  ["Orthographic", () => configure({ cameraId: null, orthographic: true })],
  ...session.items
    .filter((it) => it.kind.endsWith(" Camera"))
    .map((it): Entry => [
      it.name,
      () => activate(it.id),
      undefined,
      false,
      true,
    ]),
  null,
  ...views
    .slice(1)
    .map((direction): Entry => [direction, () => cameraView(direction)]),
];
function xr(mode: "immersive-vr" | "immersive-ar") {
  if (!viewport) return notify("The 3D viewport is unavailable.");
  void viewport.enterXR(mode).catch(fail);
}
const viewMenu = (): Entry[] => [
  ["Focus selection", focus, shortcuts.keys.Focus.toUpperCase()],
  [
    grid ? "Hide grid" : "Show grid",
    toggleGrid,
    shortcuts.keys.Grid.toUpperCase(),
  ],
  [
    settings().helpers ? "Hide helpers" : "Show helpers",
    () => configure({ helpers: !settings().helpers }),
  ],
  ...(
    [
      ["cameraHelpers", "camera guides"],
      ["lightHelpers", "light guides"],
      ["skeletonHelpers", "skeleton guides"],
    ] as const
  ).map(([key, name]): Entry => [
    (settings()[key] ? "Hide " : "Show ") + name,
    () => configure({ [key]: !settings()[key], helpers: true }),
  ]),
  ["Scene settings", () => openPanel("Project", "scene-settings")],
  [
    document.fullscreenElement ? "Exit fullscreen" : "Fullscreen",
    () => {
      if (!document.fullscreenEnabled)
        return notify("Fullscreen is unavailable in this browser.");
      void (
        document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen()
      ).catch(fail);
    },
  ],
  ["Enter VR", () => xr("immersive-vr")],
  ["Enter AR", () => xr("immersive-ar")],
  null,
  ...cameraMenu(),
];
const renderMenu = (): Entry[] => [
  ["Image…", () => render("image")],
  ["Video…", () => render("video")],
  null,
  [
    player.playing() ? "Pause" : "Play",
    player.toggle,
    shortcuts.keys.Play.toUpperCase(),
  ],
  ["Stop", player.stop],
  [
    "Add keyframe",
    player.keyframe,
    shortcuts.keys.Keyframe.toUpperCase(),
    !session.selected,
  ],
];
const helpMenu = (): Entry[] => [
  ["Controls & shortcuts", help, "?"],
  ["Font license", () => window.open(fontLicenseUrl, "_blank", "noopener")],
  [
    "Codec licenses",
    () => window.open("./draco-LICENSE.txt", "_blank", "noopener"),
  ],
  [
    "fourJS documentation",
    () =>
      window.open(
        embedded ? "https://danielsimonjr.com/fourJS/api/" : "../api/",
        "_blank",
        "noopener",
      ),
  ],
  [
    "Editor guide",
    () =>
      window.open(
        "https://github.com/danielsimonjr/fourJS/tree/main/examples/editor",
        "_blank",
        "noopener",
      ),
  ],
];
const exportMenu = (): Entry[] => [
  ["3D model (.glb)", () => void exportScene("glb")],
  ...(settings().clips?.some((c) => c.layers?.length && !c.layersMuted)
    ? ([
        ["GLB (bake layers)", () => void exportScene("glb", true)],
        ["GLTF (bake layers)", () => void exportScene("gltf", true)],
      ] as Entry[])
    : []),
  ["Viewport image (.png)", () => void exportScene("png")],
  ["Project (.json)", saveFile],
  null,
  [
    "DRC (selected mesh)",
    () => void exportScene("drc"),
    undefined,
    !session.selected,
  ],
  ...exportExtensions
    .filter((ext) => ext !== "glb")
    .map((ext): Entry => [
      ext === "json"
        ? "Object (.json)"
        : ext === "obj-mtl"
          ? "OBJ + MTL (.zip)"
          : ext.toUpperCase().replace("-BINARY", " (binary)"),
      () => void exportScene(ext),
    ]),
  null,
  ["Website (.zip)", publishScene],
];
const nav = document.querySelector("nav")!;
nav.append(
  dropdown("File", fileMenu),
  dropdown("Edit", editMenu),
  dropdown("Add", addMenu),
  dropdown("View", viewMenu),
  dropdown("Render", renderMenu),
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
      ...renderMenu(),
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
gridButton.setAttribute("aria-pressed", String(grid));
toolbar.append(
  ui("hr"),
  gridButton,
  action("Focus selection (F)", focus, "focus"),
);

function refreshTooltips() {
  const labels = {
    select: "Select",
    translate: "Move",
    rotate: "Rotate",
    scale: "Scale",
  } as const;
  const hint = (button: HTMLButtonElement, label: string, key: string) => {
    button.title = button.ariaLabel = label + " (" + key.toUpperCase() + ")";
  };
  for (const [tool, button] of tools)
    hint(button, labels[tool], shortcuts.keys[labels[tool]]);
  hint(gridButton, "Toggle grid", shortcuts.keys.Grid);
  hint(
    toolbar.lastElementChild as HTMLButtonElement,
    "Focus selection",
    shortcuts.keys.Focus,
  );
}
refreshTooltips();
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
resizer();
const gridSetting = toggle("Show grid", grid, toggleGrid);
function cameraTools() {
  const s = settings();
  const mode =
    session.items.find((it) => it.id === s.cameraId)?.name ??
    (s.orthographic ? "Orthographic" : "Perspective");
  const label = {
    solid: "Solid",
    material: "Material",
    realistic: "Realistic",
    wireframe: "Wireframe",
    normals: "Normals",
  };
  const shading = dropdown(
    label[s.shading],
    () =>
      Object.entries(label).map(([key, val]) => [
        val,
        () => configure({ shading: key as EditorSettings["shading"] }),
      ]),
    "layers",
  );
  shading.title = "Viewport shading";
  const lens = dropdown(mode, cameraMenu, "cube");
  if (s.cameraId) lens.translate = false;
  byId("camera").replaceChildren(lens, shading);
}
const refreshTree = tree(
  session,
  edit,
  dropdown("Add object", addMenu, "plus", false, false),
  focus,
  () => openPanel("Project", "scene-settings"),
);
const refreshInspector = inspector(
  session,
  duplicate,
  remove,
  sync,
  (edit) => player.editTrack(edit),
  () => player.playhead(),
);
const player = timeline(session, show, (item) => {
  refreshInspector(item);
  refreshProperties.sample(item);
});
const tracks = animationTracks(
  session,
  player.seek,
  player.playhead,
  () => {
    if (!player.playing()) sync();
  },
  player.pause,
  () => openPanel("Project", "animation-settings"),
);
const refreshProperties = properties(
  session,
  edit,
  () => viewport,
  activate,
  download,
  sync,
);
const language = installLanguage();
const refreshPanels = panels(storage, {
  language,
  playhead: () => {
    player.pause();
    return player.playhead();
  },
  name: promptProject,
  download: saveFile,
  open: () => picker.click(),
  publish: publishScene,
  reset: () => cameraView("Perspective"),
  jump,
  grid: gridSetting,
  shortcuts,
});
function refresh() {
  back.disabled = !session.canUndo;
  forward.disabled = !session.canRedo;
  title.querySelector("span")!.textContent = session.name;
  document.title = session.name + " · fourJS Editor";
  player.changed();
  tracks.refresh();
  cameraTools();
  refreshTree();
  refreshInspector(session.selected ? player.current(session.selected) : null);
  sync();
  refreshProperties();
  refreshProperties.sample(
    session.selected ? player.current(session.selected) : null,
  );
  refreshPanels();
  void storage.persist();
}
session.onDidChange(refresh);
setTool("select");
refresh();
document.addEventListener("keydown", (event) => {
  if (
    event.defaultPrevented ||
    event.altKey ||
    document.querySelector("dialog[open],.menu") ||
    (event.target instanceof HTMLElement &&
      (event.target.closest("input,select,textarea,[contenteditable=true]") ||
        (event.target.closest('[role="slider"]') &&
          ["Delete", "Backspace"].includes(event.key)) ||
        (event.target.closest("button") && ["Enter", " "].includes(event.key))))
  )
    return;
  const key = event.key.toLowerCase();
  if (player.playing() && key !== "escape") return;
  const ctrl: Record<string, () => void> = {
    z: event.shiftKey ? redo : undo,
    y: redo,
    s: saveFile,
    o: () => picker.click(),
    i: () => models.click(),
    d: duplicate,
    a: edit.all,
    c: edit.copy,
    v: edit.paste,
    x: () => {
      edit.copy();
      remove();
    },
    g: event.shiftKey ? edit.ungroup : edit.group,
  };
  const other: Record<string, () => void> = {
    backspace: remove,
    escape: () => {
      player.stop();
      setTool("select");
    },
    "?": help,
    " ": player.toggle,
  };
  const action =
    event.ctrlKey || event.metaKey
      ? Object.hasOwn(ctrl, key)
        ? ctrl[key]
        : undefined
      : (shortcuts.lookup(key) ??
        (Object.hasOwn(other, key) ? other[key] : undefined));
  if (typeof action === "function") {
    event.preventDefault();
    if (!event.repeat) action();
  }
});
async function initialize() {
  try {
    const { createViewport: mountViewport } = await import("./viewport.ts");
    viewport = await mountViewport(
      document.querySelector("canvas")!,
      {
        select(id, extend) {
          if (player.playing()) return;
          edit.select(id, extend);
          if (id) tabs.selected = "Scene";
        },
        transform(next, final) {
          const clamp = (values: Vec, min: number, max: number) =>
            values.map((n) => Math.min(max, Math.max(min, n))) as Vec;
          if (final)
            edit.moveTogether({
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
      },
      rendererOptions,
    );
    sync();
    refreshProperties();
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
