import { action, input, notify, row, ui } from "./controls.js";
import { meshBuffers } from "./imported-mesh.js";
import { authoredPose } from "./motion.js";
import { bakeMorphs, editMorph } from "./morph-targets.js";
import { readItem } from "./project.js";
import type { Item, Session } from "./types.js";

/** Edit the displayed pose, committing one undo step when a slider is released. */
export function morphControls(
  session: Session,
  item: Item,
  preview: (next: Item) => void,
) {
  const panel = ui("div", "morph-controls");
  const data = item.mesh;
  if (!data?.morphs?.length) throw Error("Select a mesh with morph targets.");
  const targets = data.morphs;
  let displayed = item;
  const weights = () =>
    displayed.sampledWeights ?? targets.map((m) => m.weight);
  const readers: ((weight: number) => void)[] = [];
  function commit(label: string, edit: () => Item) {
    try {
      const next = edit();
      readItem(next);
      session.update(next, label);
    } catch (error) {
      preview(displayed);
      sample(displayed);
      notify(
        error instanceof Error
          ? error.message
          : "Unable to edit this morph target.",
      );
    }
  }
  function setWeights(label: string, sampledWeights: number[]) {
    commit(label, () => authoredPose({ ...displayed, sampledWeights }));
  }
  panel.append(ui("h3", "", "Morph targets"));
  targets.forEach((target, index) => {
    const label = "Morph " + String(index + 1);
    const name = input(label + " name", "text", target.name, (value) => {
      if (!value.trim()) name.value = target.name;
      else if (value.trim() !== target.name)
        commit("Rename morph target", () => ({
          ...item,
          mesh: editMorph(data, index, { name: value }),
        }));
    });
    name.maxLength = 64;
    const slider = ui("input");
    slider.type = "range";
    slider.ariaLabel = label + " weight slider";
    slider.step = "0.001";
    const adjusted = (weight: number) =>
      weights().map((w, i) => (i === index ? weight : w));
    const set = (weight: number) => {
      if (weight !== weights()[index])
        setWeights("Change morph weight", adjusted(weight));
    };
    const value = input(label + " weight", "number", "", () => {
      if (!value.value || !value.checkValidity()) {
        value.value = String(weights()[index]);
        notify("Use a morph weight between −10 and 10.");
      } else set(value.valueAsNumber);
    });
    value.min = "-10";
    value.max = "10";
    value.step = "any";
    slider.oninput = () => {
      value.value = slider.value;
      preview({ ...displayed, sampledWeights: adjusted(slider.valueAsNumber) });
    };
    slider.onchange = () => set(slider.valueAsNumber);
    slider.onpointercancel = () => {
      sample(displayed);
      preview(displayed);
    };
    readers.push((weight) => {
      slider.min = String(Math.min(0, Math.floor(weight)));
      slider.max = String(Math.max(1, Math.ceil(weight)));
      slider.value = value.value = String(weight);
    });
    const controls = ui("div", "inline");
    controls.append(slider, value);
    panel.append(row(label, name), row("Weight", controls));
  });
  const zero = action("Reset weights", () =>
    setWeights(
      "Reset morph weights",
      targets.map(() => 0),
    ),
  );
  const bake = action("Bake morphs", () =>
    commit("Bake morphs", () => {
      const source = meshBuffers(data);
      try {
        return { ...item, mesh: bakeMorphs(data, source) };
      } finally {
        source.dispose();
      }
    }),
  );
  bake.disabled = !!item.keyframes?.some((k) => k.weights);
  bake.title = bake.disabled
    ? "Remove the morph keyframes before baking this mesh."
    : "Replace the targets with the blended shape. Undo restores editable targets.";
  panel.append(zero, bake);
  function sample(next: Item) {
    if (next.id !== item.id) return;
    displayed = next;
    const values = weights();
    readers.forEach((read, i) => read(values[i]));
    zero.disabled = values.every((weight) => weight === 0);
  }
  sample(item);
  return { panel, sample };
}
