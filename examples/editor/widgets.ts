import { action, input, notify, row, ui } from "./controls.ts";

/** One labelled numeric field, rejecting invalid edits without mutating the scene. */
export function numeric(
  label: string,
  value: number,
  min: number,
  max: number,
  change: (value: number) => void,
  step: number | "any" = "any",
) {
  const field = input(label, "number", String(value), () => {
    if (
      !field.value ||
      !field.validity.valid ||
      !Number.isFinite(field.valueAsNumber)
    ) {
      field.value = String(value);
      notify("Enter a value between " + min + " and " + max + ".");
      return;
    }
    change(field.valueAsNumber);
  });
  field.min = String(min);
  field.max = String(max);
  field.step = String(step);
  return row(label, field);
}

/** Present typed values with optional localized display labels. */
export function options<T extends string>(
  label: string,
  value: T,
  choices: readonly T[],
  change: (key: T) => void,
  display: (key: T) => string = (k) => k[0]?.toUpperCase() + k.slice(1),
) {
  const field = ui("select");
  field.ariaLabel = label;
  for (const k of choices) {
    const option = ui("option", "", display(k));
    option.value = k;
    field.append(option);
  }
  field.value = value;
  field.onchange = () => change(field.value as T);
  return row(label, field);
}

/** Color field displaying the value next to the browser picker. */
export function swatch(
  label: string,
  value: string,
  change: (color: string) => void,
) {
  const el = ui("div", "swatch");
  const field = input(label, "color", value, change);
  const hex = input(label + " hex", "text", value.toUpperCase(), (v) => {
    if (/^#[0-9a-f]{6}$/i.test(v)) change(v);
    else hex.value = value;
  });
  el.append(field, hex);
  return row(label, el);
}

/** Group settings using native disclosure controls. */
export function fold(label: string, expanded = false) {
  const panel = ui("details", "fold");
  panel.open = expanded;
  const head = ui("summary", "", label);
  head.dataset.section = label;
  panel.append(head);
  return panel;
}

/** Preserve disclosure state across inspector refreshes. */
export function refreshSections(
  container: HTMLElement,
  children: HTMLElement[],
) {
  const opens = new Map(
    Array.from(container.querySelectorAll("details"), (el) => [
      el.querySelector("summary")?.dataset.section,
      el.open,
    ]),
  );
  for (const el of children) {
    if (el instanceof HTMLDetailsElement)
      el.open =
        opens.get(el.querySelector("summary")?.dataset.section) ?? el.open;
  }
  container.replaceChildren(...children);
}

/** Convert a local image into a bounded, portable project texture. */
export async function imageData(file: File) {
  if (file.size > 12 * 1024 * 1024)
    throw Error("Select an image smaller than 12 MiB.");
  const bitmap = /\.tga$/i.test(file.name)
    ? await (
        await import("./model-images.js")
      ).tgaBitmap(await file.arrayBuffer())
    : await createImageBitmap(file);
  try {
    const target = ui("canvas");
    const scale = Math.min(1, 1536 / Math.max(bitmap.width, bitmap.height));
    target.width = Math.max(1, Math.round(bitmap.width * scale));
    target.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = target.getContext("2d");
    if (!ctx) throw Error("Image processing is unavailable.");
    ctx.drawImage(bitmap, 0, 0, target.width, target.height);
    const data = target.toDataURL("image/webp", 0.92);
    if (data.length > 4 * 1024 * 1024) throw Error("Choose a smaller image.");
    return data;
  } finally {
    bitmap.close();
  }
}

/** Pick or clear a local texture, without allowing remote image URLs. */
export function imagePicker(
  label: string,
  value: string | undefined,
  change: (image?: string) => void,
) {
  const tools = ui("div", "inline");
  const file = ui("input");
  file.type = "file";
  file.accept = "image/png,image/webp,image/jpeg,image/bmp,image/gif,.tga";
  file.hidden = true;
  file.ariaLabel = label + " file";
  file.onchange = async () => {
    const source = file.files?.[0];
    if (!source) return;
    try {
      change(await imageData(source));
    } catch (e) {
      notify(String(e));
    }
  };
  tools.append(
    file,
    action(value ? "Replace" : "Choose image", () => file.click()),
  );
  if (value) {
    const thumb = ui("img");
    thumb.src = value;
    thumb.alt = label;
    tools.prepend(thumb);
    tools.append(action("Clear " + label, () => change(), "close"));
  }
  return row(label, tools);
}
