import { ParameterInspector } from "fourJS/diagnostics";
import { Group, OrthographicCamera } from "@fourjs/scene";
import * as T from "three";
import { Parameters } from "three/addons/inspector/tabs/Parameters.js";

const camera = new OrthographicCamera({
  left: -2,
  right: 2,
  top: 2,
  bottom: -2,
  near: 0.1,
  far: 100,
});
const node = new Group(),
  eye = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 100),
  other = new T.Group();
const panel = new ParameterInspector(
  document.querySelector("#native"),
  "Scene controls",
);
const setZoom = (value) => {
  camera.zoom = value;
  camera.updateProjectionMatrix();
};
panel
  .addNumber("Zoom", () => camera.zoom, setZoom, { min: 1, max: 5, step: 0.25 })
  .addBoolean(
    "Visible",
    () => node.visible,
    (value) => {
      node.visible = value;
    },
  )
  .addChoice(
    "Layers",
    new Map([
      ["Default", 1],
      ["Overlay", 8],
    ]),
    () => node.layers,
    (value) => {
      node.layers = value;
    },
  )
  .addAction("Reset", () => {
    setZoom(1);
    node.visible = true;
    node.layers = 1;
  });
const tab = new Parameters(),
  group = tab.createGroup("Scene controls");
document.querySelector("#reference").append(tab.content);
const zoom = group.add(eye, "zoom", 1, 5, 0.25);
zoom.onChange(() => eye.updateProjectionMatrix());
group.add(other, "visible");
group.add(other.layers, "mask", { Default: 1, Overlay: 8 });
group.add(
  {
    Reset: () => {
      eye.zoom = 1;
      eye.updateProjectionMatrix();
      other.visible = true;
      other.layers.mask = 1;
    },
  },
  "Reset",
);
const settings = { title: "Key light", tint: "#44bb88" };
const referenceSettings = {
  title: settings.title,
  tint: new T.Color(settings.tint),
};
panel
  .addText(
    "Title",
    () => settings.title,
    (v) => {
      settings.title = v;
    },
  )
  .addColor(
    "Tint",
    () => settings.tint,
    (v) => {
      settings.tint = v;
    },
  );
const titleEditor = group.add(referenceSettings, "title");
group.addColor(referenceSettings, "tint");
window.compareEditableSettings = () => [
  [settings.title, settings.tint],
  [referenceSettings.title, "#" + referenceSettings.tint.getHexString()],
];
window.presentInspectorText = (visible) => {
  panel.controls[4].rename("Display name");
  panel.controls[4].setVisible(visible);
  titleEditor.name("Display name");
  if (visible) titleEditor.show();
  else titleEditor.hide();
};
window.inspectorState = () => [
  [camera.zoom, camera.projectionMatrix.elements[0], node.visible, node.layers],
  [
    eye.zoom,
    eye.projectionMatrix.elements[0],
    other.visible,
    other.layers.mask,
  ],
];
window.refreshInspector = () => {
  setZoom(4);
  panel.refresh();
};
window.removeInspector = () => panel.dispose();

import { FrameTimelineInspector, groupTimelineCalls } from "fourJS/diagnostics";
import { countDraw, createRenderStatistics } from "@fourjs/render";
import { Timeline } from "three/addons/inspector/tabs/Timeline.js";

window.compareFrameTimelines = () => {
  class Backend {
    draw() {}
  }
  const backend = new Backend();
  const upstream = new Timeline();
  upstream.renderer = { backend, info: { frame: 0 }, inspector: { fps: 48 } };
  upstream.startRecording();
  const native = new FrameTimelineInspector(document.body);
  const renderer = { statistics: createRenderStatistics() };
  native.start();
  for (let id = 1; id <= 3; id++) {
    upstream.renderer.info.frame = id;
    native.beginFrame(id, 1 / 48);
    for (let count = 1; count <= id; count++) {
      backend.draw({
        object: { isMesh: true, count },
        material: {},
        geometry: {},
        getDrawParameters: () => ({ vertexCount: 6 }),
      });
      native.pass("draw", renderer, () =>
        countDraw(renderer.statistics, true, 6, count),
      );
    }
  }
  upstream.stopRecording();
  native.stop();
  const result = [
    native.frames.map((frame) => [
      frame.id,
      frame.fps,
      frame.calls.map((call) => call.triangles),
    ]),
    upstream.frames.map((frame) => [
      frame.id,
      frame.fps,
      frame.calls.map((call) => call.details.triangles),
    ]),
  ];
  native.dispose();
  return result;
};

import { ConsoleInspector } from "fourJS/diagnostics";
import { Console as ThreeConsole } from "three/addons/inspector/tabs/Console.js";

window.compareInspectorConsole = async () => {
  const host = document.createElement("section"),
    ref = new ThreeConsole();
  document.body.append(host, ref.content);
  const nativeCopies = [],
    refCopies = [];
  const panel = new ConsoleInspector(host, (t) => {
    nativeCopies.push(t);
  });
  const old = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: (t) => {
        refCopies.push(t);
        return Promise.resolve();
      },
    },
  });
  const states = [];
  const visible = () => [
    ...ref.logContainer.querySelectorAll(".log-message:not(.hidden)"),
  ];
  const snap = () => {
    const rows = [...host.querySelector('[role="log"]').children];
    states.push({
      actual: [
        panel.visibleText,
        panel.unreadErrors,
        panel.unreadWarnings,
        rows.length,
        ...rows
          .filter((r) => !r.hidden)
          .map((r) => Number(r.lastChild.textContent) || 1),
      ],
      expected: [
        visible()
          .map((row) => row.dataset.rawText)
          .join("\n"),
        ref.unreadErrors,
        ref.unreadWarns,
        ref.logContainer.children.length,
        ...visible().map(
          (r) => Number(r.querySelector(".log-count-badge").textContent) || 1,
        ),
      ],
    });
  };
  const add = (type, msg) => {
    panel.addMessage(type, msg);
    ref.addMessage(type, msg);
  };
  const copy = async () => {
    await panel.copy();
    ref.copyAll(ref.content.querySelector(".console-copy-button"));
  };
  try {
    panel.setActive(false);
    ref.setActive(false);
    add("info", "ready");
    add("warn", "Frame budget");
    add("warn", "Frame budget");
    add("error", "frame lost");
    add("info", "last");
    snap();
    panel.setActive(true);
    ref.setActive(true);
    const search = host.querySelector('input[type="text"]'),
      rs =
        ref.content.querySelector(".console-filter-input") ??
        ref.content.querySelector('input[type="text"]');
    for (const input of [search, rs]) {
      input.value = "FrAmE";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    snap();
    await copy();
    const warn = host.querySelectorAll('input[type="checkbox"]')[1],
      rw = ref.content.querySelector('input[data-type="warn"]');
    for (const input of [warn, rw]) {
      input.checked = false;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    snap();
    await copy();
    function select(node) {
      const r = document.createRange();
      r.setStart(node, 0);
      r.setEnd(node, 5);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(r);
    }
    select(host.querySelector('[data-level="error"]').firstChild);
    await panel.copy();
    select(ref.logContainer.querySelector(".error .log-body").firstChild);
    ref.copyAll(ref.content.querySelector(".console-copy-button"));
    getSelection().removeAllRanges();
    for (let i = 0; i < 205; i++) add("info", "system " + i);
    panel.setFilter("");
    ref.filterText = "";
    ref.applyFilters();
    snap();
    return { states, nativeCopies, refCopies };
  } finally {
    if (old) Object.defineProperty(navigator, "clipboard", old);
    else delete navigator.clipboard;
    panel.dispose();
    host.remove();
    ref.content.remove();
  }
};

window.compareTimelineGroups = () => {
  class Backend {
    beginScope() {}
    upload() {}
    dispatch() {}
    finishScope() {}
  }
  const ref = new Timeline(),
    native = new FrameTimelineInspector(document.createElement("section"));
  const a = new Backend(),
    b = new Backend();
  ref.renderer = { backend: b, info: { frame: 1 }, inspector: { fps: 60 } };
  ref.startRecording();
  native.observe(a, ["beginScope", "finishScope", "dispatch", "upload"]);
  native.start();
  native.beginFrame(1, 1 / 60);
  for (const backend of [a, b]) {
    backend.beginScope();
    backend.upload();
    backend.upload();
    backend.beginScope();
    backend.dispatch();
    backend.finishScope();
    backend.upload();
    backend.finishScope();
  }
  native.stop();
  ref.stopRecording();
  const results = [];
  for (const mode of ["hierarchy", "counts"]) {
    ref.isHierarchicalView = mode === "hierarchy";
    ref.renderTimelineTrack(ref.frames[0]);
    const expected = ref.flatList.map((entry) => [
      entry.call.method,
      entry.call.count,
      entry.indent,
    ]);
    const actual = groupTimelineCalls(native.frames[0], mode).map((entry) => [
      entry.method,
      entry.count,
      entry.depth,
    ]);
    results.push({ actual, expected });
  }
  native.dispose();
  return results;
};
