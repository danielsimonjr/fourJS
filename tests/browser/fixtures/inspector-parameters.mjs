import { ParameterInspector } from "fourJS/diagnostics";
import { Group, OrthographicCamera } from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-parameters.json" with { type: "json" };
const recorded = recordedPage(recording);

const camera = new OrthographicCamera({
  left: -2,
  right: 2,
  top: 2,
  bottom: -2,
  near: 0.1,
  far: 100,
});
const node = new Group();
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
const settings = { title: "Key light", tint: "#44bb88" };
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
window.compareEditableSettings = () => [
  [settings.title, settings.tint],
  recorded("edited settings"),
];
window.presentInspectorText = (visible) => {
  panel.controls[4].rename("Display name");
  panel.controls[4].setVisible(visible);
};
const r187 = recorded.inOrder("parameters");
window.inspectorState = () => [
  [camera.zoom, camera.projectionMatrix.elements[0], node.visible, node.layers],
  r187("state"),
];
window.refreshInspector = () => {
  setZoom(4);
  panel.refresh();
};
window.removeInspector = () => panel.dispose();

import { FrameTimelineInspector, groupTimelineCalls } from "fourJS/diagnostics";
import { countDraw, createRenderStatistics } from "@fourjs/render";

window.compareFrameTimelines = () => {
  const native = new FrameTimelineInspector(document.body);
  const renderer = { statistics: createRenderStatistics() };
  native.start();
  for (let id = 1; id <= 3; id++) {
    native.beginFrame(id, 1 / 48);
    for (let count = 1; count <= id; count++) {
      native.pass("draw", renderer, () =>
        countDraw(renderer.statistics, true, 6, count),
      );
    }
  }
  native.stop();
  const result = [
    native.frames.map((frame) => [
      frame.id,
      frame.fps,
      frame.calls.map((call) => call.triangles),
    ]),
    recorded("timeline frames"),
  ];
  native.dispose();
  return result;
};

import { ConsoleInspector } from "fourJS/diagnostics";

window.compareInspectorConsole = async () => {
  const host = document.createElement("section");
  document.body.append(host);
  const nativeCopies = [];
  const panel = new ConsoleInspector(host, (t) => {
    nativeCopies.push(t);
  });
  const states = [];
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
      expected: recorded(`console ${states.length}`),
    });
  };
  const add = (type, msg) => panel.addMessage(type, msg);
  try {
    panel.setActive(false);
    add("info", "ready");
    add("warn", "Frame budget");
    add("warn", "Frame budget");
    add("error", "frame lost");
    add("info", "last");
    snap();
    panel.setActive(true);
    const search = host.querySelector('input[type="text"]');
    search.value = "FrAmE";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    snap();
    await panel.copy();
    const warn = host.querySelectorAll('input[type="checkbox"]')[1];
    warn.checked = false;
    warn.dispatchEvent(new Event("change", { bubbles: true }));
    snap();
    await panel.copy();
    const range = document.createRange(),
      message = host.querySelector('[data-level="error"]').firstChild;
    range.setStart(message, 0);
    range.setEnd(message, 5);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    await panel.copy();
    selection.removeAllRanges();
    for (let i = 0; i < 205; i++) add("info", "system " + i);
    panel.setFilter("");
    snap();
    return {
      states,
      nativeCopies,
      refCopies: recorded("console copies"),
    };
  } finally {
    panel.dispose();
    host.remove();
  }
};

window.compareTimelineGroups = () => {
  class Backend {
    beginScope() {}
    upload() {}
    dispatch() {}
    finishScope() {}
  }
  const native = new FrameTimelineInspector(document.createElement("section"));
  const backend = new Backend();
  native.observe(backend, ["beginScope", "finishScope", "dispatch", "upload"]);
  native.start();
  native.beginFrame(1, 1 / 60);
  backend.beginScope();
  backend.upload();
  backend.upload();
  backend.beginScope();
  backend.dispatch();
  backend.finishScope();
  backend.upload();
  backend.finishScope();
  native.stop();
  const results = [];
  for (const mode of ["hierarchy", "counts"]) {
    const expected = recorded(`timeline ${mode}`);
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
