import { expect, it, vi } from "vitest";
import { InspectorSettings } from "../src/diagnostics.js";
import {
  FrameTimelineInspector,
  ParameterInspector,
} from "../src/diagnostics.js";

class Element extends EventTarget {
  children: Element[] = [];
  ownerDocument = { createElement: () => new Element() };
  textContent: string | null = null;
  attrs = new Map<string, string>();
  value = "";
  checked = false;
  removed = false;
  append(...els: Element[]) {
    this.children.push(...els);
  }
  remove() {
    this.removed = true;
  }
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }
}
it("refreshes bound controls, normalizes numeric input and disconnects retained elements", () => {
  const host = new Element(),
    panel = new ParameterInspector(host, "Lights");
  let n = 2,
    visible = true,
    mode = 5;
  const changed = vi.fn((v: number) => {
    n = v;
  });
  const modes = new Map([
    ["One", 1],
    ["Five", 5],
  ]);
  panel
    .addNumber("Power", () => n, changed, { min: 0, max: 4, step: 0.5 })
    .addNumber("Free", () => n, changed)
    .addBoolean(
      "Visible",
      () => visible,
      (v) => {
        visible = v;
      },
    )
    .addChoice(
      "Mode",
      modes,
      () => mode,
      (v) => {
        mode = v;
      },
    )
    .addAction("Reset", () => {
      n = 1;
    });
  const [header, num, free, check, select, action] = host.children[0].children;
  expect(header.textContent).toBe("Lights");
  const box = num.children[0].children[0],
    slider = num.children[1],
    toggle = check.children[0].children[0],
    choice = select.children[0].children[0];
  box.value = "77";
  box.dispatchEvent(new Event("change"));
  expect(n).toBe(4);
  expect(slider.value).toBe("4");
  slider.value = "2.5";
  slider.dispatchEvent(new Event("input"));
  expect(n).toBe(2.5);
  expect(box.value).toBe("2.5");
  box.value = "";
  box.dispatchEvent(new Event("change"));
  box.value = "bogus";
  box.dispatchEvent(new Event("change"));
  expect(changed).toHaveBeenCalledTimes(2);
  const text = free.children[0].children[0];
  text.value = "-26";
  text.dispatchEvent(new Event("change"));
  expect(n).toBe(-26);
  toggle.checked = false;
  toggle.dispatchEvent(new Event("change"));
  expect(visible).toBe(false);
  choice.value = "0";
  choice.dispatchEvent(new Event("change"));
  expect(mode).toBe(1);
  choice.value = "20";
  choice.dispatchEvent(new Event("change"));
  expect(choice.value).toBe("0");
  mode = 5;
  panel.refresh();
  expect(choice.value).toBe("1");
  action.dispatchEvent(new Event("click"));
  expect(slider.value).toBe("1");
  for (const range of [
    { min: NaN, max: 2 },
    { min: 0, max: NaN },
    { min: 3, max: 2 },
    { min: 0, max: 2, step: 0 },
    { min: 0, max: 2, step: NaN },
  ])
    expect(() => panel.addNumber("invalid", () => n, changed, range)).toThrow();
  panel.addNumber("Default step", () => n, changed, { min: 0, max: 3 });
  panel.dispose();
  panel.dispose();
  action.dispatchEvent(new Event("click"));
  box.value = "3";
  box.dispatchEvent(new Event("change"));
  expect(n).toBe(1);
  expect(host.children[0].removed).toBe(true);
  expect(() => panel.addAction("Gone", () => {})).toThrow(/disposed/);
});

it("records bounded frame statistics, scrubs, exports and releases controls", () => {
  const host = new Element();
  expect(() => new FrameTimelineInspector(host, 0)).toThrow(RangeError);
  const timeline = new FrameTimelineInspector(host, 2);
  const [record, clear, scrub, detail] = host.children[0].children;
  const submit = vi.fn(() => 12);
  timeline.beginFrame(0, 1);
  expect(timeline.pass("unrecorded", {}, submit)).toBe(12);
  record.dispatchEvent(new Event("click"));
  timeline.pass("before frame", {}, submit);
  const renderer = { statistics: { drawCalls: 3, triangles: 9, instances: 1 } };
  for (const id of [1, 2, 3]) {
    timeline.beginFrame(id, id === 3 ? 0 : 0.02);
    timeline.pass("scene", renderer, () => {
      renderer.statistics.drawCalls++;
      renderer.statistics.triangles += 12;
      renderer.statistics.instances += 2;
    });
    timeline.pass("compute", {}, submit);
  }
  record.dispatchEvent(new Event("click"));
  expect(timeline.frames.map((f) => f.id)).toEqual([2, 3]);
  expect(JSON.parse(timeline.exportJSON())[1].fps).toBe(0);
  scrub.value = "0";
  scrub.dispatchEvent(new Event("input"));
  expect(JSON.parse(detail.textContent!)).toEqual({
    id: 2,
    fps: 50,
    calls: [
      { method: "scene", drawCalls: 1, triangles: 12, instances: 2 },
      { method: "compute", drawCalls: null, triangles: null, instances: null },
    ],
  });
  clear.dispatchEvent(new Event("click"));
  expect(timeline.frames).toEqual([]);
  timeline.dispose();
  expect(host.children[0].removed).toBe(true);
});

it("restores registered editors, respects storage scope and owns only mounted controls", () => {
  const host = new Element(),
    data = new Map<string, string>(),
    storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
      removeItem: (k: string) => {
        data.delete(k);
      },
    };
  const panel = (url: string) => new InspectorSettings(host, { storage, url });
  const a = panel("one"),
    mount = vi.fn();
  expect(() => a.setActive("missing", true)).toThrow();
  a.register("edit", mount);
  expect(() => a.register("edit", mount)).toThrow();
  a.setActive("edit", true);
  a.setActive("edit", true);
  expect(mount).toHaveBeenCalledTimes(1);
  a.dispose();
  const b = panel("one");
  b.register("edit", mount);
  expect(mount).toHaveBeenCalledTimes(2);
  b.setScope("origin");
  b.dispose();
  const c = panel("two");
  c.register("edit", mount);
  expect(mount).toHaveBeenCalledTimes(3);
  c.setActive("edit", false);
  c.setActive("edit", true);
  c.setScope("url");
  c.dispose();
  const d = panel("three");
  d.register("edit", mount);
  expect(mount).toHaveBeenCalledTimes(4);
  const [settings] = host.children.slice(-1);
  const [, , clear, edit] = settings.children;
  const input = edit.children[0].children[0];
  input.checked = true;
  input.dispatchEvent(new Event("change"));
  expect(mount).toHaveBeenCalledTimes(5);
  clear.dispatchEvent(new Event("click"));
  expect(data.size).toBe(0);
  d.register("broken", () => {
    throw Error("editor failed");
  });
  expect(() => d.setActive("broken", true)).toThrow("editor failed");
  d.dispose();
});
it("keeps editor controls usable when persisted data is malformed or storage is denied", () => {
  const host = new Element(),
    storage = {
      getItem: () => "{",
      setItem: () => {
        throw Error("quota");
      },
      removeItem: () => {
        throw Error("denied");
      },
    };
  const panel = new InspectorSettings(host, { storage });
  panel.setScope("origin");
  panel.clear();
  panel.dispose();
});
it("restores boolean preferences before editing and reapplies defaults on clear", () => {
  let raw: string | null = null;
  const host = new Element(),
    storage = {
      getItem: () => raw,
      setItem: (_key: string, value: string) => {
        raw = value;
      },
      removeItem: () => {
        raw = null;
      },
    };
  const apply = vi.fn();
  const a = new InspectorSettings(host, { storage, url: "site" });
  a.addBoolean("Overdraw", false, apply);
  expect(() => a.addBoolean("Overdraw", false, apply)).toThrow();
  const input = host.children[0].children[3].children[0].children[0];
  input.checked = true;
  input.dispatchEvent(new Event("change"));
  expect(apply).toHaveBeenLastCalledWith(true);
  a.dispose();
  const b = new InspectorSettings(host, { storage, url: "site" });
  b.addBoolean("Overdraw", false, apply);
  expect(apply).toHaveBeenLastCalledWith(true);
  b.clear();
  expect(apply).toHaveBeenLastCalledWith(false);
  b.dispose();
});
