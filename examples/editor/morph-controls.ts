import { action, input, notify, row, ui } from "./controls.js";
import { meshBuffers } from "./imported-mesh.js";
import { bakeMorphs, editMorph } from "./morph-targets.js";
import { readItem } from "./project.js";
import type { Item, MeshData, Session } from "./types.js";

/** Edit names and weights independently, retaining each previous blend for undo. */
export function morphControls(session: Session, item: Item): HTMLElement {
  const panel = ui("div", "morph-controls");
  const data = item.mesh;
  if (!data?.morphs?.length) return panel;
  const targets = data.morphs;
  function commit(label: string, edit: () => MeshData) {
    try {
      const next = { ...item, mesh: edit() };
      readItem(next);
      session.update(next, label);
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "Unable to edit this morph target.",
      );
    }
  }
  panel.append(ui("h3", "", "Morph targets"));
  targets.forEach((target, index) => {
    const label = "Morph " + String(index + 1);
    const name = input(label + " name", "text", target.name, (value) => {
      if (!value.trim()) name.value = target.name;
      else if (value.trim() !== target.name)
        commit("Rename morph target", () =>
          editMorph(data, index, { name: value }),
        );
    });
    name.maxLength = 64;
    const slider = ui("input");
    slider.type = "range";
    slider.ariaLabel = label + " weight slider";
    slider.min = String(Math.min(0, Math.floor(target.weight)));
    slider.max = String(Math.max(1, Math.ceil(target.weight)));
    slider.step = "0.001";
    slider.value = String(target.weight);
    const set = (weight: number) => {
      if (weight !== target.weight)
        commit("Change morph weight", () => editMorph(data, index, { weight }));
    };
    const value = input(
      label + " weight",
      "number",
      String(target.weight),
      () => {
        if (!value.value || !value.checkValidity()) {
          value.value = String(target.weight);
          notify("Use a morph weight between −10 and 10.");
        } else set(value.valueAsNumber);
      },
    );
    value.min = "-10";
    value.max = "10";
    value.step = "any";
    slider.oninput = () => {
      value.value = slider.value;
    };
    slider.onchange = () => set(slider.valueAsNumber);
    const controls = ui("div", "inline");
    controls.append(slider, value);
    panel.append(row(label, name), row("Weight", controls));
  });
  const zero = action("Reset weights", () =>
    commit("Reset morph weights", () => ({
      ...data,
      morphs: targets.map((target) => ({ ...target, weight: 0 })),
    })),
  );
  zero.disabled = targets.every((m) => m.weight === 0);
  const bake = action("Bake morphs", () =>
    commit("Bake morphs", () => {
      const source = meshBuffers(data);
      try {
        return bakeMorphs(data, source);
      } finally {
        source.dispose();
      }
    }),
  );
  bake.title =
    "Replace the targets with the blended shape. Undo restores editable targets.";
  panel.append(zero, bake);
  return panel;
}
