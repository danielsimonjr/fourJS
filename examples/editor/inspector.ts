import type { SceneEditorSession } from "fourJS/ui/editor";
import { action, byId, icon, input, row, ui } from "./controls.ts";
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
  session: SceneEditorSession<Item>,
  duplicate: () => void,
  remove: () => void,
  preview: (next: Item) => void,
) {
  const panel = byId("properties");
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
    if (session.selected) session.update({ ...session.selected, ...patch });
  }

  function section(label: string, reset?: () => void) {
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
    collapse.setAttribute("aria-expanded", "true");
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
        const item = session.selected;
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
          edit({ [key]: next });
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
      wrapper.append(ui("span", axis, axis), field);
      return wrapper;
    });
    const line = row(label, ...axes);
    line.classList.add("vector");
    transform.append(line);
  }
  numbers("position", "Position", -10000, 10000);
  numbers("rotation", "Rotation (°)", -36000, 36000);
  numbers("scale", "Scale", 0.001, 1000);
  const material = section("Material");
  const swatch = ui("div", "swatch");
  const color = input("Material color", "color", "#ffffff", (value) =>
    edit({ color: value }),
  );
  const hex = input("Hex color", "text", "", (value) => {
    const next = "#" + value.trim().replace(/^#/, "");
    if (/^#[a-f\d]{6}$/i.test(next)) edit({ color: next.toLowerCase() });
    else hex.value = session.selected?.color.toUpperCase() ?? "";
  });
  hex.maxLength = 7;
  color.oninput = () => {
    if (session.selected) preview({ ...session.selected, color: color.value });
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
      if (session.selected) preview({ ...session.selected, [key]: value });
    };
    readers.push((item) => show(item[key]));
    const line = row(label, range, number);
    line.classList.add("finish");
    material.append(line);
  }
  slider("roughness", "Roughness");
  slider("metalness", "Metalness");
  function refresh(item: Item | null) {
    form.hidden = !item;
    empty.hidden = !!item;
    if (item) {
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

/** Mount the scene list and reuse rows by item ID as the project changes. */
export function tree(
  session: SceneEditorSession<Item>,
  addButton: HTMLButtonElement,
  focus: () => void,
) {
  const list = byId("items");
  const toggle = action(
    "Scene",
    () => {
      list.hidden = !list.hidden;
      toggle.setAttribute("aria-expanded", String(!list.hidden));
    },
    "layers",
    true,
  );
  toggle.prepend(icon("down", 16));
  toggle.setAttribute("aria-expanded", "true");
  byId("root").append(toggle, addButton);
  const rows = new Map<string, HTMLElement>();
  let previousSelection: string | undefined;
  return () => {
    const ids = new Set(session.items.map((item) => item.id));
    for (const [id, el] of rows) {
      if (!ids.has(id)) {
        el.remove();
        rows.delete(id);
      }
    }
    session.items.forEach(({ id, visible, name }, index) => {
      let line = rows.get(id);
      if (!line) {
        line = ui("div", "item");
        const select = action("Select", () => session.select(id), "cube");
        select.append(ui("span"));
        select.ondblclick = focus;
        const eye = action("Visibility", () => {
          const item = session.items.find((it) => it.id === id);
          if (item) session.update({ ...item, visible: !item.visible });
        });
        line.append(select, eye);
        rows.set(id, line);
      }
      if (list.children[index] !== line)
        list.insertBefore(line, list.children[index] ?? null);
      const [select, eye] = Array.from(line.querySelectorAll("button"));
      const active = id === session.selected?.id;
      line.classList.toggle("selected", active);
      line.classList.toggle("muted", !visible);
      select.setAttribute("aria-pressed", String(active));
      select.title = select.ariaLabel = name;
      select.querySelector("span")!.textContent = name;
      eye.title = eye.ariaLabel = (visible ? "Hide " : "Show ") + name;
      eye.replaceChildren(icon(visible ? "eye" : "hide", 17));
    });
    const selected = session.selected?.id;
    if (selected && selected !== previousSelection) {
      const line = rows.get(selected)!;
      if (
        line.offsetTop < list.scrollTop ||
        line.offsetTop + line.offsetHeight > list.scrollTop + list.clientHeight
      )
        list.scrollTop = line.offsetTop;
    }
    previousSelection = selected;
  };
}
