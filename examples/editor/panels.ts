import {
  layerExportNotice,
  maxLayerTargets,
  layerRoots,
  maxLayers,
  relinkLayers,
  updateLayers,
} from "./clip-layers.js";
import { textureLibrary } from "./texture-library.ts";
import { worldControls, rendererControls } from "./world-controls.ts";
import { action, byId, input, notify, row, ui } from "./controls.ts";
import { toggle } from "./inspector.ts";
import { preference, remember, type openSession } from "./preferences.ts";
import {
  initialSettings,
  type EditorSettings,
  type Item,
  type ClipLayer,
} from "./types.ts";
import { fold, numeric, options, refreshSections, swatch } from "./widgets.ts";
import { checkCapacity } from "./project.ts";
import { playbackRange, saveClip } from "./clip-playback.js";

const keyDefaults = {
  Select: "q",
  Move: "w",
  Rotate: "e",
  Scale: "r",
  Focus: "f",
  Grid: "g",
  Keyframe: "k",
  Play: "p",
  Delete: "delete",
};
/** Commands with remappable single-key shortcuts. */
export type Commands = Record<keyof typeof keyDefaults, () => void>;
/** Return a map of active shortcuts and controls for rebinding them. */
export function bindings(commands: Commands, update: () => void) {
  const names = Object.keys(keyDefaults) as (keyof Commands)[];
  const keys = { ...keyDefaults };
  for (const name of names) keys[name] = preference("key." + name, keys[name]);
  function fields() {
    const group = fold("Keyboard shortcuts");
    for (const name of names) {
      const key = input(
        name + " shortcut",
        "text",
        keys[name].toUpperCase(),
        () => {},
      );
      key.readOnly = true;
      key.onkeydown = (e) => {
        if (e.key === "Tab" || e.key === "Escape") return;
        e.preventDefault();
        const v = e.key.toLowerCase();
        if (
          (v.length !== 1 && v !== "delete") ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          ["?", " "].includes(v)
        )
          return;
        if (names.some((other) => other !== name && keys[other] === v)) {
          notify("That key is already assigned.");
          return;
        }
        keys[name] = v;
        key.value = v.toUpperCase();
        remember("key." + name, v);
        update();
      };
      group.append(row(name, key));
    }
    group.append(
      action("Reset shortcuts", () => {
        for (const name of names) {
          keys[name] = keyDefaults[name];
          remember("key." + name, keys[name]);
        }
        update();
        const replacement = fields();
        replacement.open = true;
        group.replaceWith(replacement);
      }),
    );
    return group;
  }
  return {
    fields,
    keys,
    lookup: (key: string) => {
      const name = names.find((n) => keys[n] === key);
      return name ? commands[name] : undefined;
    },
  };
}
type Storage = Awaited<ReturnType<typeof openSession>>;
interface Actions {
  name: () => void;
  download: () => void;
  open: () => void;
  publish: () => void;
  reset: () => void;
  jump: (index: number) => void;
  grid: HTMLInputElement;
  shortcuts: ReturnType<typeof bindings>;
  playhead: () => number;
  language?: () => HTMLElement;
}

function surfaces(item: Item) {
  return (
    item.kind !== "Group" &&
    !item.kind.endsWith(" Camera") &&
    !item.kind.endsWith(" Light")
  );
}

function resource(source: Item, selected: Item, geometry: boolean): Item {
  if (geometry)
    return {
      ...selected,
      kind: source.kind,
      geometry: source.geometry,
      mesh: source.mesh,
    };
  const {
    color,
    roughness,
    metalness,
    material,
    surface,
    side,
    opacity,
    emissive,
    wireframe,
    flatShading,
    texture,
  } = source;
  return {
    ...selected,
    color,
    roughness,
    metalness,
    material,
    surface,
    side,
    opacity,
    emissive,
    wireframe,
    flatShading,
    texture,
  };
}

/** Keep draft changes local to the dialog until Apply can commit one history entry. */
function editLayerTargets(
  choices: ReadonlyMap<string, string>,
  roots: readonly string[],
  includeDescendants: boolean,
  apply: (ids: string[], descendants: boolean) => void,
) {
  const selected = new Set(roots);
  const dialog = ui("dialog", "target-dialog");
  dialog.ariaLabel = "Edit targets";
  const filter = ui("input");
  filter.type = "search";
  filter.ariaLabel = filter.placeholder = "Search objects";
  const list = ui("div", "target-list");
  const count = ui("output");
  count.setAttribute("aria-live", "polite");
  const descendants = toggle(
    "Include descendants",
    includeDescendants,
    () => {},
  );
  const accept = action("Apply targets", () => {
    dialog.close();
    apply([...selected], descendants.checked);
  });
  function refresh() {
    count.value = selected.size + " / " + maxLayerTargets;
    accept.disabled = !selected.size || selected.size > maxLayerTargets;
  }
  const entries = Array.from(choices, ([id, name]) => {
    const entry = ui("label");
    const box = ui("input");
    box.type = "checkbox";
    box.checked = selected.has(id);
    box.onchange = () => {
      if (box.checked) selected.add(id);
      else selected.delete(id);
      refresh();
    };
    const label = ui("span", "", name || id);
    label.translate = false;
    label.title = id;
    entry.append(box, label);
    if (!name)
      entry.append(ui("span", "layer-notice", "Missing object (muted)"));
    list.append(entry);
    return { entry, search: (name + " " + id).toLowerCase() };
  });
  filter.oninput = () => {
    const query = filter.value.trim().toLowerCase();
    for (const { entry, search } of entries)
      entry.hidden = !search.includes(query);
  };
  const actions = ui("div", "actions");
  actions.append(
    count,
    action("Cancel", () => dialog.close()),
    accept,
  );
  dialog.append(
    ui("h2", "", "Edit targets"),
    filter,
    list,
    row("Include descendants", descendants),
    actions,
  );
  refresh();
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
  filter.focus();
}

function targetControls(
  items: readonly Item[],
  layer: ClipLayer,
  change: (patch: Partial<ClipLayer>) => void,
) {
  const roots = layerRoots(layer);
  const parents = new Set(items.map((item) => item.parentId));
  const counts = new Map<string, number>();
  for (const { name } of items) counts.set(name, (counts.get(name) ?? 0) + 1);
  const choices = new Map<string, string>();
  const target = ui("select");
  target.ariaLabel = "Layer target";
  target.append(new Option("All animated objects", ""));
  for (const { name, id, kind, keyframes } of items) {
    const label = counts.get(name)! > 1 ? name + " · " + id : name;
    choices.set(id, label);
    // A group without keys can still direct animation on its descendants.
    if (
      !keyframes?.length &&
      kind !== "Group" &&
      !parents.has(id) &&
      id !== layer.targetId
    )
      continue;
    const option = new Option(label, id);
    option.translate = false;
    target.append(option);
  }
  for (const id of roots) if (!choices.has(id)) choices.set(id, "");
  if (layer.targetIds) {
    const multiple = new Option("Multiple objects", "", false, true);
    multiple.disabled = true;
    target.append(multiple);
  } else if (layer.targetId) {
    if (!choices.get(layer.targetId))
      target.append(new Option("Missing object (muted)", layer.targetId));
    target.value = layer.targetId;
  }
  function setRoots(ids: string[], include: boolean) {
    change({
      targetId: ids.length === 1 ? ids[0] : undefined,
      targetIds: ids.length > 1 ? ids : undefined,
      includeDescendants: ids.length && include ? true : undefined,
    });
  }
  target.onchange = () =>
    setRoots(target.value ? [target.value] : [], !!layer.includeDescendants);
  const edit = action(
    "Edit targets",
    () =>
      editLayerTargets(choices, roots, !!layer.includeDescendants, setRoots),
    "edit",
  );
  edit.setAttribute("aria-haspopup", "dialog");
  const field = ui("div", "layer-targets");
  field.append(target, edit);
  const rows = [row("Layer target", field)];
  if (roots.length)
    rows.push(
      row(
        "Include descendants",
        toggle("Include descendants", !!layer.includeDescendants, (checked) =>
          change({ includeDescendants: checked ? true : undefined }),
        ),
      ),
    );
  return rows;
}

function layerControls(
  items: readonly Item[],
  settings: EditorSettings,
  set: (patch: Partial<EditorSettings>) => void,
) {
  const current = playbackRange(settings);
  const clips = settings.clips ?? [];
  if (!current.name || clips.length < 2) return [];
  const layers = current.layers ?? [];
  const available = clips.filter(
    (clip) =>
      clip !== current && !layers.some((layer) => layer.source === clip.name),
  );
  const section = ui("div", "clip-layers");
  section.append(ui("h3", "", "Clip layers"));
  function sources(value?: string) {
    const choices = ui("select");
    choices.ariaLabel = "Layer source";
    for (const { name } of clips) {
      if (name !== value && !available.some((clip) => clip.name === name))
        continue;
      const option = new Option(name, name);
      option.translate = false;
      choices.append(option);
    }
    if (value) choices.value = value;
    return choices;
  }
  function apply(next: ClipLayer[]) {
    set(updateLayers(settings, next, current.layersMuted));
  }
  if (layers.length)
    section.append(
      row(
        "Enable layers",
        toggle("Enable layers", !current.layersMuted, (enabled) =>
          set(updateLayers(settings, layers, !enabled)),
        ),
      ),
      ui("p", "layer-notice", layerExportNotice),
    );
  for (const [index, layer] of layers.entries()) {
    const group = ui("fieldset", "clip-layer");
    const legend = ui("legend", "", layer.source);
    legend.translate = false;
    group.append(legend);
    function change(patch: Partial<ClipLayer>) {
      const next = [...layers];
      const updated = { ...layer, ...patch };
      if (!updated.targetId) delete updated.targetId;
      if (!updated.targetIds) delete updated.targetIds;
      if (!updated.includeDescendants) delete updated.includeDescendants;
      if (!updated.additive) delete updated.additive;
      next[index] = updated;
      apply(next);
    }
    if (available.length) {
      const source = sources(layer.source);
      source.onchange = () => change({ source: source.value });
      group.append(row("Layer source", source));
    }
    const mode = ui("select");
    mode.ariaLabel = "Layer mode";
    mode.append(new Option("Blend", "blend"), new Option("Add motion", "add"));
    mode.value = layer.additive ? "add" : "blend";
    mode.onchange = () =>
      change({ additive: mode.value === "add" ? true : undefined });
    group.append(
      ...targetControls(items, layer, change),
      row("Layer mode", mode),
    );
    if (layer.additive)
      group.append(
        ui(
          "p",
          "layer-notice",
          "Adds movement from the start of the source clip. Color and visibility stay unchanged.",
        ),
      );
    function move(to: number) {
      const next = [...layers];
      [next[index], next[to]] = [next[to], next[index]];
      apply(next);
    }
    const tools = ui("div", "inline");
    if (layers.length > 1) {
      const up = action("Move layer up", () => move(index - 1), "up");
      const down = action("Move layer down", () => move(index + 1), "down");
      up.disabled = index === 0;
      down.disabled = index === layers.length - 1;
      tools.append(up, down);
    }
    tools.append(
      action(
        "Remove layer",
        () => apply(layers.filter((entry) => entry !== layer)),
        "trash",
        true,
      ),
    );
    group.append(
      numeric("Start weight", layer.startWeight, 0, 1, (startWeight) =>
        change({ startWeight }),
      ),
      numeric("End weight", layer.endWeight, 0, 1, (endWeight) =>
        change({ endWeight }),
      ),
      numeric("Source start (0–1)", layer.from, 0, 1, (from) =>
        change({ from }),
      ),
      numeric("Source end (0–1)", layer.to, 0, 1, (to) => change({ to })),
      tools,
    );
    section.append(group);
  }
  if (available.length && layers.length < maxLayers) {
    const choice = sources();
    choice.ariaLabel = "New layer source";
    section.append(
      row("New layer source", choice),
      action(
        "Add layer",
        () =>
          apply([
            ...layers,
            {
              source: choice.value,
              from: 0,
              to: 1,
              startWeight: 0.5,
              endWeight: 0.5,
            },
          ]),
        "plus",
        true,
      ),
    );
  }
  return [section];
}

function clipControls(
  items: readonly Item[],
  settings: EditorSettings,
  set: (patch: Partial<EditorSettings>) => void,
  playhead: () => number,
) {
  const clips = settings.clips ?? [];
  const current = playbackRange(settings);
  const select = ui("select");
  select.ariaLabel = "Clip";
  select.append(new Option("Full timeline", ""));
  for (const { name } of clips) {
    const option = new Option(name, name);
    option.translate = false;
    select.append(option);
  }
  select.value = current.name;
  select.onchange = () => set({ activeClip: select.value || undefined });
  const name = input("Clip name", "text", current.name, () => {});
  name.maxLength = 128;
  function boundary(label: string, value: number) {
    const field = input(label, "number", String(value), () => {});
    field.min = "0";
    field.max = String(settings.duration);
    field.step = "any";
    field.required = true;
    return field;
  }
  const start = boundary("Start (s)", current.start);
  const end = boundary("End (s)", current.end);
  function marker(field: HTMLInputElement, label: string) {
    const controls = ui("div", "inline");
    controls.append(
      field,
      action(
        label,
        () => {
          field.value = String(playhead());
          field.focus();
          field.select();
        },
        "key",
      ),
    );
    return controls;
  }
  function submit(replace: boolean) {
    if (!start.reportValidity() || !end.reportValidity()) return;
    try {
      set(
        saveClip(
          settings,
          {
            name: name.value,
            start: start.valueAsNumber,
            end: end.valueAsNumber,
          },
          replace,
        ),
      );
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }
  const buttons = ui("div", "inline");
  buttons.style.flexWrap = "wrap";
  const add = action("Add clip", () => submit(false));
  add.disabled = clips.length >= 64;
  buttons.append(add);
  if (current.name)
    buttons.append(
      action("Update clip", () => submit(true)),
      action("Delete clip", () =>
        set({
          activeClip: undefined,
          clips: relinkLayers(
            clips.filter((clip) => clip.name !== current.name),
            current.name,
          ),
        }),
      ),
    );
  return [
    row("Clip", select),
    row("Clip name", name),
    row("Start (s)", marker(start, "Use playhead for start")),
    row("End (s)", marker(end, "Use playhead for end")),
    buttons,
    ...layerControls(items, settings, set),
  ];
}

/** Mount project, renderer, resource, history and local preference controls. */
export function panels(storage: Storage, actions: Actions) {
  const { session } = storage;
  const settings = byId("settings");
  const project = byId("project");
  const flag = (name: string, value: boolean, fn: (v: boolean) => void) =>
    row(name, toggle(name, value, fn));
  const stats = byId("stats");
  stats.hidden = preference("stats") === "off";
  function refresh() {
    const s = session.settings ?? initialSettings;
    const set = (patch: Partial<EditorSettings>) =>
      session.configure({ ...s, ...patch }, "Change " + Object.keys(patch)[0]);
    const title = action("Rename project", actions.name, "edit", true);
    title.translate = false;
    title.replaceChildren(title.firstChild!, ui("span", "", session.name));
    const scene = fold("Scene", true);
    scene.id = "scene-settings";
    scene.append(
      ...worldControls(session),
      options(
        "Fog",
        s.fog,
        ["none", "linear", "exp2"],
        (fog) => set({ fog }),
        (v) =>
          v === "exp2" ? "Exponential" : v === "none" ? "None" : "Linear",
      ),
    );
    if (s.fog !== "none")
      scene.append(
        swatch("Fog color", s.fogColor, (fogColor) => set({ fogColor })),
      );
    if (s.fog === "linear")
      scene.append(
        numeric(
          "Fog near",
          s.fogNear,
          0,
          Math.min(10000, s.fogFar - 0.0001),
          (fogNear) => set({ fogNear }),
        ),
        numeric(
          "Fog far",
          s.fogFar,
          Math.max(0.001, s.fogNear + 0.0001),
          100000,
          (fogFar) => set({ fogFar }),
        ),
      );
    if (s.fog === "exp2")
      scene.append(
        numeric("Density", s.fogDensity, 0, 10, (fogDensity) =>
          set({ fogDensity }),
        ),
      );
    const render = fold("Renderer", true);
    render.append(...rendererControls(session));
    const animation = fold("Animation", true);
    animation.id = "animation-settings";
    animation.append(
      numeric(
        "Duration (s)",
        s.duration,
        Math.max(0.1, ...(s.clips ?? []).map((clip) => clip.end)),
        3600,
        (duration) => set({ duration }),
      ),
      numeric("Speed", s.timeScale, -10, 10, (timeScale) => set({ timeScale })),
      flag("Loop", s.loop, (loop) => set({ loop })),
      ...clipControls(session.items, s, set, actions.playhead),
    );
    const sources = fold("Resources");
    const choices = session.items.filter(surfaces);
    const target = session.selected;
    sources.append(
      ui(
        "p",
        "",
        choices.length +
          " objects with geometry and materials. Select an object in Scene, then choose a source to copy from.",
      ),
    );
    if (target && surfaces(target)) {
      for (const kind of ["Geometry", "Material"]) {
        const field = options(
          kind + " source",
          "",
          ["", ...choices.filter((it) => it !== target).map((it) => it.id)],
          (id) => {
            const source = choices.find((it) => it.id === id);
            if (!source) return;
            if (
              kind === "Geometry" &&
              (target.mesh?.skin || source.mesh?.skin)
            ) {
              notify("A skinned mesh needs its original geometry.");
              refresh();
              return;
            }
            if (
              kind === "Geometry" &&
              target.keyframes?.some((frame) => frame.weights) &&
              source.mesh !== target.mesh
            ) {
              notify("Remove morph keyframes before replacing this geometry.");
              refresh();
              return;
            }
            const item = resource(source, target, kind === "Geometry");
            try {
              checkCapacity(
                session.items.map((it) => (it === target ? item : it)),
              );
              session.update(item, "Copy " + kind.toLowerCase());
            } catch (e) {
              notify(String(e));
              refresh();
            }
          },
          (id) => choices.find((it) => it.id === id)?.name ?? "Choose…",
        );
        sources.append(field);
      }
    }
    sources.append(
      textureLibrary(session, target && surfaces(target) ? target : undefined),
    );
    const publish = fold("Publish", true);
    publish.append(
      flag("Include editor", s.editable, (editable) => set({ editable })),
      action("Download website (.zip)", actions.publish, "download", true),
    );
    refreshSections(project, [
      ui("h2", "", "Project"),
      row("Name", title),
      action("Save project", actions.download, "download", true),
      action("Open project…", actions.open),
      scene,
      render,
      animation,
      sources,
      publish,
    ]);
    const transform = fold("Transform snapping", true);
    transform.append(
      options("Space", s.space, ["world", "local"], (space) => set({ space })),
      numeric("Move step", s.translationSnap, 0, 100, (translationSnap) =>
        set({ translationSnap }),
      ),
      numeric("Rotate (°)", s.rotationSnap, 0, 360, (rotationSnap) =>
        set({ rotationSnap }),
      ),
      numeric("Scale step", s.scaleSnap, 0, 100, (scaleSnap) =>
        set({ scaleSnap }),
      ),
      ui("p", "", "Use zero for continuous movement."),
    );
    const view = fold("Viewport", true);
    view.append(
      row("Show grid", actions.grid),
      flag("Statistics", !stats.hidden, (checked) => {
        stats.hidden = !checked;
        remember("stats", checked ? "on" : "off");
      }),
      flag("Helpers", s.helpers, (helpers) => set({ helpers })),
      flag("Camera guides", s.cameraHelpers, (cameraHelpers) =>
        set({ cameraHelpers }),
      ),
      flag("Light guides", s.lightHelpers, (lightHelpers) =>
        set({ lightHelpers }),
      ),
      flag("Skeleton guides", s.skeletonHelpers, (skeletonHelpers) =>
        set({ skeletonHelpers }),
      ),
      action("Reset camera", actions.reset, "reset", true),
    );
    const history = fold("History", true);
    history.id = "revisions";
    const list = ui("div", "revisions");
    const states = session.history;
    for (const [index, state] of states.entries()) {
      const revision = action(state.label, () => actions.jump(index));
      revision.translate = false;
      revision.setAttribute(
        "aria-current",
        String(index === session.historyIndex),
      );
      list.prepend(revision);
    }
    if (!storage.embedded)
      history.append(
        flag("Keep history", storage.persistent, storage.setPersistent),
      );
    history.append(
      list,
      action("Clear history", () => {
        if (confirm("Remove the undo and redo history for this project?"))
          storage.clearHistory();
      }),
    );
    refreshSections(settings, [
      ui("h2", "", "Settings"),
      storage.embedded
        ? ui(
            "p",
            "",
            "This website opens its packaged scene on every visit. Use Save project to keep your changes.",
          )
        : flag("Autosave", storage.autosave, storage.setAuto),
      ...(actions.language ? [actions.language()] : []),
      view,
      transform,
      history,
      actions.shortcuts.fields(),
    ]);
  }
  return refresh;
}
