import type { CurveEdit } from "./transform-curves.js";
import type { Session } from "./types.ts";
import { action, byId, input, row, ui } from "./controls.ts";
import {
  authoredPose,
  hasPaint,
  outgoing,
  type AppearanceEdit,
} from "./motion.ts";
import type { Item, Vec } from "./types.ts";

type Transform = "position" | "rotation" | "scale";
type Finish = "roughness" | "metalness";

/** Create a checkbox and report its state when the user toggles it. */
export function toggle(
  label: string,
  checked: boolean,
  change: (value: boolean) => void,
) {
  const box = ui("input");
  box.type = "checkbox";
  box.checked = checked;
  box.ariaLabel = label;
  box.onchange = () => change(box.checked);
  return box;
}

/** Mount the property controls and return a function to display the selected item. */
export function inspector(
  session: Session,
  duplicate: () => void,
  remove: () => void,
  preview: (next: Item) => void,
  editTrack: (edit: AppearanceEdit | CurveEdit) => void,
  playhead: () => number,
) {
  const panel = byId("properties");
  let displayed: Item | null = null;
  const empty = ui("p", "empty");
  panel.append(empty);
  const form = ui("div");
  panel.append(form);
  const heading = ui("div", "heading");
  heading.append(
    ui("h2", "", "Properties"),
    action("Duplicate", duplicate, "copy"),
    action("Delete", remove, "trash"),
  );
  const name = input("Object name", "text", "", (value) => {
    const clean = value.trim();
    if (clean && clean !== session.selected?.name) edit({ name: clean });
    else name.value = session.selected?.name ?? "";
  });
  name.maxLength = 64;
  const visible = toggle("Visible", true, (checked) =>
    edit({ visible: checked }),
  );
  const fields = ui("section", "fields");
  fields.append(heading, row("Name", name), row("Visible", visible));
  form.append(fields);

  function edit(patch: Partial<Item>) {
    const first = session.selected?.keyframes?.[0]?.appearance;
    if (first && Object.keys(patch).length === 1) {
      if (patch.visible !== undefined && first.visible !== undefined)
        return editTrack({ channel: "visible", value: patch.visible });
      if (patch.color !== undefined && first.color)
        return editTrack({ channel: "color", value: patch.color });
      if (patch.opacity !== undefined && first.opacity !== undefined)
        return editTrack({ channel: "opacity", value: patch.opacity });
    }
    if (session.selected)
      session.update(
        { ...session.selected, ...patch },
        "Edit " + session.selected.name,
      );
  }

  function section(label: string, reset?: () => void, collapsed = false) {
    const section = ui("section", "fields");
    const head = ui("div", "heading");
    const contents = ui("div");
    const collapse = action(
      label,
      () => {
        contents.hidden = !contents.hidden;
        collapse.setAttribute("aria-expanded", String(!contents.hidden));
      },
      "down",
      true,
    );
    contents.hidden = collapsed;
    collapse.setAttribute("aria-expanded", String(!collapsed));
    head.append(collapse);
    if (reset) head.append(action("Reset transform", reset, "reset"));
    section.append(head, contents);
    form.append(section);
    return contents;
  }

  const transform = section("Transform", () =>
    edit({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }),
  );
  const readers: ((item: Item) => void)[] = [];
  function numbers(key: Transform, label: string, min: number, max: number) {
    const axes = ["X", "Y", "Z"].map((axis, i) => {
      const wrapper = ui("label", "axis");
      const field = input(label + " " + axis, "number", "", () => {
        const item =
          displayed?.id === session.selected?.id ? displayed : session.selected;
        if (!item) return;
        const next: Vec = [...item[key]];
        const value = field.valueAsNumber;
        if (
          !field.validity.badInput &&
          Number.isFinite(value) &&
          value >= min &&
          value <= max &&
          value !== next[i]
        ) {
          next[i] = value;
          edit(authoredPose({ ...item, [key]: next }));
        }
        field.value = next[i].toFixed(3);
      });
      field.step = "0.001";
      field.min = String(min);
      field.max = String(max);
      field.onfocus = () => field.select();
      readers.push((item) => {
        field.value = item[key][i].toFixed(3);
      });
      const handle = ui("span", axis, axis);
      handle.title =
        "Drag to adjust " + axis + ". Hold Shift for smaller steps.";
      let start = 0,
        origin = 0;
      handle.onpointerdown = (event) => {
        if (!displayed || event.button !== 0) return;
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
        start = event.clientX;
        origin = displayed[key][i];
      };
      handle.onpointermove = (event) => {
        if (!displayed || !handle.hasPointerCapture(event.pointerId)) return;
        const delta =
          (event.clientX - start) *
          (key === "rotation" ? 1 : 0.01) *
          (event.shiftKey ? 0.1 : 1);
        const vec: Vec = [...displayed[key]];
        vec[i] = Math.max(min, Math.min(max, origin + delta));
        field.value = vec[i].toFixed(3);
        preview({ ...displayed, [key]: vec });
      };
      handle.onpointerup = (event) => {
        if (handle.hasPointerCapture(event.pointerId))
          field.dispatchEvent(new Event("change"));
      };
      handle.onpointercancel = () => {
        if (displayed) {
          field.value = displayed[key][i].toFixed(3);
          preview(displayed);
        }
      };
      wrapper.append(handle, field);
      return wrapper;
    });
    const line = row(label, ...axes);
    line.classList.add("vector");
    transform.append(line);
  }
  numbers("position", "Position", -10000, 10000);
  numbers("rotation", "Rotation (°)", -36000, 36000);
  numbers("scale", "Scale", 0.001, 1000);
  const curves = section("Transform curves", undefined, true);
  const prompt = ui("p", "empty", "Choose a key on the timeline.");
  curves.append(prompt);
  let keyIndex = -1;
  readers.push((item) => {
    curves.parentElement!.hidden = (item.keyframes?.length ?? 0) < 2;
    keyIndex = item.keyframes?.findIndex((k) => k.time === playhead()) ?? -1;
    const last = keyIndex === (item.keyframes?.length ?? 0) - 1;
    prompt.hidden =
      keyIndex >= 0 && (!last || !!item.keyframes?.[keyIndex].tangents);
    if (!prompt.hidden)
      prompt.textContent =
        keyIndex < 0
          ? "Choose a key on the timeline."
          : "Choose an earlier key to set interpolation.";
  });
  for (const [key, label] of [
    ["position", "Position"],
    ["scale", "Scale"],
  ] as const) {
    const mode = ui("select");
    mode.ariaLabel = label + " interpolation";
    for (const [value, title] of [
      ["linear", "Linear"],
      ["step", "Hold"],
      ["cubic", "Cubic"],
      ["partial", "Mixed hold"],
    ]) {
      const option = ui("option", "", title);
      option.value = value;
      option.disabled = value === "partial";
      mode.append(option);
    }
    mode.onchange = () => {
      const value = mode.value;
      if (value === "linear" || value === "step" || value === "cubic")
        editTrack({ key, mode: value });
    };
    const line = row(label, mode);
    curves.append(line);
    readers.push((item) => {
      const frame = item.keyframes?.[keyIndex];
      const hold = frame?.interpolation?.[key];
      const last = keyIndex === (item.keyframes?.length ?? 0) - 1;
      line.hidden = !frame || (last && !frame.tangents?.[key]?.in);
      mode.hidden = last;
      mode.value = frame?.tangents?.[key]?.out
        ? "cubic"
        : Array.isArray(hold)
          ? "partial"
          : hold === "step"
            ? "step"
            : "linear";
    });
    for (const side of ["in", "out"] as const) {
      const text = side === "in" ? "incoming slope" : "outgoing slope";
      const inputs: HTMLInputElement[] = [];
      const axes = ["X", "Y", "Z"].map((axis, i) => {
        const wrapper = ui("label", "axis");
        const field = input(
          label + " " + text + " " + axis,
          "number",
          "",
          () => {
            const value = field.valueAsNumber;
            if (Number.isFinite(value))
              editTrack({ key, side, axis: i, value });
            else
              field.value = String(
                displayed?.keyframes?.[keyIndex]?.tangents?.[key]?.[side]?.[
                  i
                ] ?? "",
              );
          },
        );
        field.step = "any";
        field.onfocus = () => field.select();
        inputs.push(field);
        wrapper.append(ui("b", axis, axis), field);
        return wrapper;
      });
      const slopes = row(side === "in" ? "In / s" : "Out / s", ...axes);
      slopes.classList.add("vector");
      curves.append(slopes);
      readers.push((item) => {
        const values = item.keyframes?.[keyIndex]?.tangents?.[key]?.[side];
        slopes.hidden = !values;
        if (values)
          inputs.forEach((field, i) => {
            field.value = String(values[i]);
          });
      });
    }
  }
  const material = section("Material");
  const swatch = ui("div", "swatch");
  const color = input("Material color", "color", "#ffffff", (value) =>
    edit({ color: value }),
  );
  const hex = input("Hex color", "text", "", (value) => {
    const next = "#" + value.trim().replace(/^#/, "");
    if (/^#[a-f\d]{6}$/i.test(next)) edit({ color: next.toLowerCase() });
    else hex.value = displayed?.color.toUpperCase() ?? "";
  });
  hex.maxLength = 7;
  color.oninput = () => {
    if (displayed)
      preview({
        ...displayed,
        color: color.value,
        sampledAppearance: undefined,
      });
    hex.value = color.value.toUpperCase();
  };
  swatch.append(color, hex);
  material.append(row("Color", swatch));
  function slider(key: Finish, label: string) {
    const range = input(label + " slider", "range", "0", (value) =>
      edit({ [key]: Number(value) }),
    );
    const number = input(label, "number", "", () => {
      if (number.validity.valid && number.value)
        edit({ [key]: number.valueAsNumber });
      else number.value = session.selected?.[key].toFixed(2) ?? "";
    });
    for (const field of [range, number]) {
      field.min = "0";
      field.max = "1";
      field.step = "0.01";
    }
    function show(value: number) {
      range.value = String(value);
      range.style.setProperty("--percent", 100 * value + "%");
      number.value = value.toFixed(2);
    }
    range.oninput = () => {
      const value = Number(range.value);
      show(value);
      if (displayed) preview({ ...displayed, [key]: value });
    };
    const line = row(label, range, number);
    readers.push((item) => {
      line.hidden = item.kind === "Sprite";
      show(item[key]);
    });
    line.classList.add("finish");
    material.append(line);
  }
  slider("roughness", "Roughness");
  slider("metalness", "Metalness");
  const opacity = input("Opacity", "number", "", () => {
    if (opacity.validity.valid && opacity.value)
      edit({ opacity: opacity.valueAsNumber });
    else opacity.value = String(displayed?.opacity ?? 1);
  });
  opacity.min = "0";
  opacity.max = "1";
  opacity.step = "any";
  material.append(row("Opacity", opacity));
  readers.push((it) => {
    opacity.value = String(Number((it.opacity ?? 1).toFixed(6)));
  });
  const keys = section("Keyed appearance", undefined, true);
  for (const [channel, label, hold] of [
    ["visible", "Animate visibility"],
    ["color", "Animate color", "Hold color"],
    ["opacity", "Animate opacity", "Hold opacity"],
  ] as const) {
    const active = toggle(label, false, (enable) =>
      editTrack({ channel, enable }),
    );
    const field = row(label, active);
    keys.append(field);
    readers.push((it) => {
      field.hidden = channel !== "visible" && !hasPaint(it);
      active.checked = it.keyframes?.[0]?.appearance?.[channel] !== undefined;
    });
    if (channel === "visible") continue;
    const step = toggle(hold, false, (value) =>
      editTrack({ channel, hold: value }),
    );
    const interpolation = row(hold, step);
    keys.append(interpolation);
    readers.push((it) => {
      interpolation.hidden = !active.checked;
      step.checked =
        outgoing(it, playhead()).interpolation?.[channel] === "step";
    });
  }
  function refresh(item: Item | null) {
    displayed = item;
    form.hidden = !item;
    empty.hidden = !!item;
    if (item) {
      material.parentElement!.hidden =
        item.kind === "Group" ||
        item.kind.endsWith(" Camera") ||
        item.kind.endsWith(" Light");
      name.value = item.name;
      visible.checked = item.visible;
      color.value = item.color;
      hex.value = item.color.toUpperCase();
      readers.forEach((read) => read(item));
    } else
      empty.textContent = session.items.length
        ? "Select an object to edit its properties."
        : "Use Add to place your first object.";
  }
  return refresh;
}
