import { preference, remember } from "./preferences.ts";
import type { RendererChoice, RendererOptions } from "./viewport.ts";
import { action, notify, row, ui } from "./controls.ts";
import { toggle } from "./inspector.ts";
import { initialSettings, type EditorSettings, type Session } from "./types.ts";
import { imageData, numeric, options, swatch } from "./widgets.ts";
import { readHDR, isHDR } from "./panorama.ts";

function configure(session: Session) {
  return (patch: Partial<EditorSettings>) =>
    session.configure(
      { ...(session.settings ?? initialSettings), ...patch },
      "Change " + Object.keys(patch)[0],
    );
}

async function panoramaData(file: File) {
  if (!/\.(hdr|rgbe|exr)$/i.test(file.name)) return imageData(file);
  if (file.size > 8 * 1024 * 1024)
    throw Error("Select an HDR image smaller than 8 MiB.");
  const type = /\.exr$/i.test(file.name) ? "image/x-exr" : "image/vnd.radiance";
  // Keep the exact compressed source, including radiance above 1.0, in the project.
  const data = await file.arrayBuffer();
  await readHDR(data, type);
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(Error("Unable to read the image."));
    reader.onerror = () => reject(Error("Unable to read the image."));
    reader.readAsDataURL(new Blob([data], { type }));
  });
}

function panoramaField(
  label: string,
  value: string | undefined,
  change: (image?: string) => void,
) {
  const group = ui("div", "inline"),
    file = ui("input");
  file.type = "file";
  file.accept = "image/png,image/webp,image/jpeg,.hdr,.rgbe,.exr";
  file.hidden = true;
  file.ariaLabel = label + " file";
  file.onchange = async () => {
    const source = file.files?.[0];
    if (!source) return;
    try {
      const data = await panoramaData(source);
      if (file.isConnected) change(data);
    } catch (e) {
      notify(String(e));
    } finally {
      file.value = "";
    }
  };
  group.append(
    file,
    action(value ? "Replace" : "Choose image", () => file.click()),
  );
  if (value) {
    if (isHDR(value))
      group.prepend(ui("span", "", value.includes("x-exr") ? "EXR" : "HDR"));
    else {
      const image = ui("img");
      image.alt = label;
      image.src = value;
      group.prepend(image);
    }
    group.append(action("Clear " + label, () => change(), "close"));
  }
  return row(label, group);
}

/** Scene background and environment controls, including independent image rotation. */
export function worldControls(session: Session): HTMLElement[] {
  const s = session.settings ?? initialSettings,
    set = configure(session);
  const mode = s.backgroundMode ?? (s.backgroundImage ? "texture" : "color");
  const fields = [
    options(
      "Background type",
      mode,
      ["color", "texture", "equirectangular"],
      (backgroundMode) => set({ backgroundMode }),
    ),
  ];
  if (mode === "color")
    fields.push(
      swatch("Background", s.background, (background) => set({ background })),
    );
  else {
    fields.push(
      panoramaField("Backdrop", s.backgroundImage, (backgroundImage) =>
        set({
          backgroundImage,
          backgroundColorSpace: isHDR(backgroundImage) ? "linear" : "srgb",
        }),
      ),
      options(
        "Color space",
        s.backgroundColorSpace,
        ["srgb", "linear", "none"],
        (backgroundColorSpace) => set({ backgroundColorSpace }),
        (key) => ({ srgb: "sRGB", linear: "Linear sRGB", none: "None" })[key],
      ),
      numeric(
        "Intensity",
        s.backgroundIntensity,
        0,
        10,
        (backgroundIntensity) => set({ backgroundIntensity }),
      ),
    );
    if (mode === "equirectangular")
      fields.push(
        numeric("Blurriness", s.backgroundBlur, 0, 1, (backgroundBlur) =>
          set({ backgroundBlur }),
        ),
        numeric(
          "Rotation (°)",
          s.backgroundRotation,
          -180,
          180,
          (backgroundRotation) => set({ backgroundRotation }),
        ),
        numeric(
          "Pitch X (°)",
          s.backgroundRotationX ?? 0,
          -180,
          180,
          (backgroundRotationX) => set({ backgroundRotationX }),
        ),
        numeric(
          "Roll Z (°)",
          s.backgroundRotationZ ?? 0,
          -180,
          180,
          (backgroundRotationZ) => set({ backgroundRotationZ }),
        ),
      );
  }
  fields.push(
    options(
      "Environment",
      s.environment,
      ["studio", "none", "room", "outdoor", "background", "equirectangular"],
      (environment) => set({ environment }),
    ),
  );
  if (s.environment === "equirectangular")
    fields.push(
      panoramaField("Light map", s.environmentImage, (environmentImage) =>
        set({
          environmentImage,
          environmentColorSpace: isHDR(environmentImage) ? "linear" : "srgb",
        }),
      ),
      options(
        "Light color space",
        s.environmentColorSpace ??
          (isHDR(s.environmentImage) ? "linear" : "srgb"),
        ["srgb", "linear", "none"],
        (environmentColorSpace) => set({ environmentColorSpace }),
        (key) => ({ srgb: "sRGB", linear: "Linear sRGB", none: "None" })[key],
      ),
    );
  if (s.environment !== "none")
    fields.push(
      numeric(
        "Light intensity",
        s.environmentIntensity,
        0,
        10,
        (environmentIntensity) => set({ environmentIntensity }),
      ),
    );
  if (s.environment === "equirectangular" || s.environment === "background")
    fields.push(
      numeric(
        "Light rotation (°)",
        s.environmentRotation,
        -180,
        180,
        (environmentRotation) => set({ environmentRotation }),
      ),
      numeric(
        "Light pitch X (°)",
        s.environmentRotationX ?? 0,
        -180,
        180,
        (environmentRotationX) => set({ environmentRotationX }),
      ),
      numeric(
        "Light roll Z (°)",
        s.environmentRotationZ ?? 0,
        -180,
        180,
        (environmentRotationZ) => set({ environmentRotationZ }),
      ),
    );
  return fields;
}

let device: RendererChoice = {
  backend: preference("renderer") === "webgpu" ? "webgpu" : "webgl",
  antialias: preference("antialias") !== "off",
};
let apply: ((choice: RendererChoice) => Promise<void>) | undefined;
let changing = false;

function detail() {
  return device.backend === "webgpu"
    ? "WebGPU preview uses 1.5× supersampling for antialiasing. XR requires WebGL 2."
    : "";
}
function updateDeviceFields(active = device) {
  const hint = document.querySelector<HTMLElement>("[data-renderer-detail]");
  if (hint) {
    hint.textContent = detail();
    hint.hidden = !hint.textContent;
  }
  const select = document.querySelector<HTMLSelectElement>("[data-backend]");
  const checkbox = document.querySelector<HTMLInputElement>("[data-antialias]");
  if (select) {
    select.value = active.backend;
    select.disabled = changing;
  }
  if (checkbox) {
    checkbox.checked = active.antialias;
    checkbox.disabled = changing;
  }
}
function saved(choice: RendererChoice) {
  device = choice;
  remember("renderer", choice.backend);
  remember("antialias", choice.antialias ? "on" : "off");
  updateDeviceFields();
}

/** Hardware choices are local preferences, independent of scene history. */
export const rendererOptions: RendererOptions = {
  initial: device,
  /** Connect a live viewport to device controls. */
  connect(handler) {
    apply = handler;
  },
  /** Reflect a lost or unavailable graphics device and inform the user. */
  fallback(choice, reason) {
    saved(choice);
    notify("Using WebGL 2. " + reason);
  },
};

async function changeDevice(patch: Partial<RendererChoice>) {
  if (changing) return;
  if (!apply) {
    notify("Wait for the viewport to finish loading.");
    updateDeviceFields();
    return;
  }
  changing = true;
  const choice = { ...device, ...patch };
  updateDeviceFields(choice);
  try {
    await apply(choice);
    saved(choice);
    notify(
      (choice.backend === "webgpu" ? "WebGPU" : "WebGL 2") +
        " active. Antialiasing " +
        (choice.antialias ? "on." : "off."),
    );
  } catch (e) {
    notify(
      (e instanceof Error ? e.message : String(e)) +
        " The previous renderer is still active.",
    );
  } finally {
    changing = false;
    updateDeviceFields();
  }
}

/** Output curve, exposure and native shadow atlas resolution. */
export function rendererControls(session: Session): HTMLElement[] {
  const s = session.settings ?? initialSettings,
    set = configure(session);
  const renderer = options(
    "Renderer",
    device.backend,
    ["webgl", "webgpu"],
    (backend) => void changeDevice({ backend }),
    (key) => (key === "webgpu" ? "WebGPU" : "WebGL 2"),
  );
  const select = renderer.querySelector("select")!;
  select.dataset.backend = "";
  const checkbox = toggle(
    "Antialias",
    device.antialias,
    (antialias) => void changeDevice({ antialias }),
  );
  checkbox.dataset.antialias = "";
  checkbox.disabled = select.disabled = changing;
  const hint = ui("p", "", detail());
  hint.dataset.rendererDetail = "";
  hint.hidden = !hint.textContent;
  const fields = [
    renderer,
    row("Antialias", checkbox),
    hint,
    options(
      "Tone mapping",
      s.toneMapping,
      ["none", "linear", "reinhard", "cineon", "aces", "agx", "neutral"],
      (toneMapping) => set({ toneMapping }),
      (v) =>
        v === "aces"
          ? "ACES Filmic"
          : v === "agx"
            ? "AgX"
            : v[0].toUpperCase() + v.slice(1),
    ),
    numeric("Exposure", s.exposure, 0, 10, (exposure) => set({ exposure })),
    row(
      "Shadows",
      toggle("Shadows", s.shadows, (shadows) => set({ shadows })),
    ),
  ];
  if (s.shadows)
    fields.push(
      options(
        "Shadow size",
        s.shadowResolution,
        ["256", "512", "1024", "2048"],
        (shadowResolution) => set({ shadowResolution }),
        (v) => v + " px",
      ),
    );
  return fields;
}
