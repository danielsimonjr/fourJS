import { action, row, ui } from "./controls.js";
import { firstTime, playbackFrame, videoDuration } from "./clip-playback.js";
import { clipSampler } from "./clip-layers.js";
import { startScripts } from "./script-runtime.js";
import { initialSettings, type Session, type ViewSettings } from "./types.js";
import type { createViewport } from "./viewport.js";
import { renderWebM, videoTiming } from "./webm.js";
import "./render-dialog.css";

type Viewport = Awaited<ReturnType<typeof createViewport>>;

function numeric(
  label: string,
  value: number,
  min: number,
  max: number,
  step = 1,
) {
  const field = ui("input");
  field.type = "number";
  field.ariaLabel = label;
  field.required = true;
  field.min = String(min);
  field.max = String(max);
  field.step = String(step);
  field.value = String(value);
  return field;
}

function choice(
  label: string,
  entries: readonly (readonly [string, string])[],
  value?: string,
) {
  const field = ui("select");
  field.ariaLabel = label;
  for (const [id, text] of entries) field.append(new Option(text, id));
  if (value !== undefined && entries.some(([id]) => id === value))
    field.value = value;
  return field;
}

function image(
  viewport: Viewport,
  width: number,
  height: number,
  format: string,
  quality: number,
) {
  if (format === "png") return viewport.png(width, height);
  return new Promise<Blob>((resolve, reject) => {
    viewport.capture(width, height, (canvas) => {
      canvas.toBlob(
        (data) => {
          if (data?.type === "image/jpeg") resolve(data);
          else reject(Error("This browser could not encode the JPEG."));
        },
        "image/jpeg",
        quality / 100,
      );
    });
  });
}

/** Render and download a clean still or a fixed-rate video, restoring the edited view afterward. */
export function renderDialog(
  viewport: Viewport,
  session: Session,
  format: "image" | "video",
  download: (data: Blob, suffix: string) => void,
  restore: () => void,
  stillTime?: number,
): void {
  const video = format === "video";
  const settings = session.settings ?? initialSettings;
  const pose = clipSampler(settings, session.items);
  const title = video ? "Render video" : "Render image";
  const dialog = ui("dialog", "render-dialog");
  dialog.setAttribute("aria-label", title);
  const controls = ui("fieldset");
  const cameras = session.items.filter((it) => it.kind.endsWith(" Camera"));
  const camera = choice(
    "Camera",
    [["", "Editor camera"], ...cameras.map((it) => [it.id, it.name] as const)],
    settings.cameraId ?? "",
  );
  const shading = choice(
    "Shading",
    [
      ["material", "Material"],
      ["realistic", "Realistic"],
      ["solid", "Solid"],
      ["normals", "Normals"],
      ["wireframe", "Wireframe"],
    ],
    settings.shading,
  );
  if (!video) shading.append(new Option("Path traced (CPU)", "trace"));
  const samples = numeric("Samples", 8, 1, 128);
  const samplesRow = row("Samples", samples);
  shading.onchange = () => {
    samplesRow.hidden = shading.value !== "trace";
    samples.disabled = samplesRow.hidden;
  };
  samplesRow.hidden = samples.disabled = true;
  const width = numeric("Width", video ? 1280 : 1920, 16, 4096, video ? 2 : 1);
  const height = numeric("Height", video ? 720 : 1080, 16, 4096, video ? 2 : 1);
  const size = ui("div", "render-size");
  size.append(width, "×", height);
  const file = choice(
    "Format",
    video
      ? [["webm", "WebM · VP8"]]
      : [
          ["png", "PNG"],
          ["jpg", "JPEG"],
        ],
  );
  const duration = numeric(
    "Duration",
    videoDuration(settings),
    0.001,
    600,
    0.1,
  );
  // A scaled clip need not end on a tenth of a second.
  duration.step = "any";
  const fps = numeric("Frame rate", 30, 1, 60);
  const quality = video
    ? choice(
        "Quality",
        [
          ["2000000", "Standard · 2 Mbps"],
          ["5000000", "High · 5 Mbps"],
          ["12000000", "Best · 12 Mbps"],
        ],
        "5000000",
      )
    : numeric("Quality", 92, 1, 100);
  const qualityRow = row(video ? "Quality" : "Quality (%)", quality);
  function updateQuality() {
    qualityRow.hidden = file.value === "png";
    quality.disabled = qualityRow.hidden;
  }
  file.onchange = updateQuality;
  updateQuality();
  controls.append(
    row("Camera", camera),
    row("Shading", shading),
    row("Format", file),
    row("Resolution", size),
  );
  if (video) {
    const timing = ui("div", "render-status");
    function updateTiming() {
      if (!duration.validity.valid || !fps.validity.valid) {
        timing.textContent = "";
        return;
      }
      const { frames, seconds } = videoTiming(
        duration.valueAsNumber,
        fps.valueAsNumber,
      );
      timing.textContent =
        String(frames) +
        (frames === 1 ? " frame" : " frames") +
        " · " +
        String(Number(seconds.toFixed(3))) +
        " s";
    }
    duration.oninput = fps.oninput = updateTiming;
    updateTiming();
    controls.append(
      row("Duration (s)", duration),
      row("Frame rate (fps)", fps),
      row("Output", timing),
    );
  }
  controls.append(qualityRow);
  if (!video) controls.append(samplesRow);

  const status = ui("div", "render-status");
  status.setAttribute("role", "status");
  const progress = ui("progress");
  progress.ariaLabel = "Render progress";
  progress.hidden = true;
  const actions = ui("div", "actions");
  let job: AbortController | undefined;
  function cancel() {
    if (job) {
      job.abort();
      status.textContent = "Canceling…";
    } else dialog.close();
  }
  const run = action("Render", () => void render());
  run.classList.add("primary");
  actions.append(action("Cancel", cancel), run);
  dialog.append(ui("h2", "", title), controls, progress, status, actions);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    cancel();
  });
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();

  async function render() {
    if (
      job ||
      Array.from(controls.querySelectorAll("input")).some(
        (field) => !field.reportValidity(),
      )
    )
      return;
    job = new AbortController();
    const { signal } = job;
    run.disabled = controls.disabled = true;
    status.textContent = video ? "Preparing video…" : "Rendering image…";
    progress.hidden = false;
    progress.removeAttribute("value");
    const w = width.valueAsNumber,
      h = height.valueAsNumber;
    const view: ViewSettings = {
      ...settings,
      cameraId: camera.value || null,
      shading:
        shading.value === "trace"
          ? "realistic"
          : (shading.value as ViewSettings["shading"]),
      helpers: false,
    };
    const items = session.items;
    let complete = false;
    try {
      const scene =
        !video && stillTime !== undefined
          ? items.map((it) => pose(it, stillTime))
          : [...items];
      viewport.sync(scene, null, "select", false, view);
      await viewport.ready();
      signal.throwIfAborted();
      let output: Blob | undefined;
      let scriptError = "";
      const player = await startScripts(
        items,
        (message) => {
          scriptError = message;
        },
        view.cameraId,
        { signal, aspect: w / h },
      );
      try {
        signal.throwIfAborted();
        if (scriptError) throw Error(scriptError);
        if (video)
          output = await renderWebM(
            {
              width: w,
              height: h,
              fps: fps.valueAsNumber,
              duration: duration.valueAsNumber,
              bitrate: Number(quality.value),
            },
            signal,
            async (seconds, encode) => {
              const { elapsed, time } = playbackFrame(settings, seconds);
              const scene = await player.sample(
                time,
                items.map((it) => pose(it, time)),
                elapsed,
              );
              if (scriptError) throw Error(scriptError);
              signal.throwIfAborted();
              viewport.sync(scene, null, "select", false, view);
              viewport.capture(w, h, encode);
            },
            (done, total) => {
              progress.max = total;
              progress.value = done;
              status.textContent =
                "Frame " + String(done) + " of " + String(total);
            },
          );
        else {
          // A still is a fresh simulation at the playhead, never a replay of prior input.
          const sampled = await player.sample(
            stillTime ?? firstTime(settings),
            scene,
          );
          if (scriptError) throw Error(scriptError);
          signal.throwIfAborted();
          if (sampled.some((item, i) => item !== scene[i]))
            viewport.sync(sampled, null, "select", false, view);
        }
      } finally {
        player.stop();
      }
      if (!video && shading.value === "trace") {
        const [{ tracedImage }, { traceScene }] = await Promise.all([
          import("./traced-image.js"),
          import("./trace-scene.js"),
        ]);
        signal.throwIfAborted();
        const maps = viewport.tracingMaps();
        const snapshot = viewport.withScene((root) =>
          traceScene(
            root,
            viewport.activeCamera(),
            w,
            h,
            cameras.find((item) => item.id === view.cameraId)?.camera
              ?.customFrustum,
            maps.details,
          ),
        );
        const started = performance.now();
        output = await tracedImage(
          snapshot,
          view,
          w,
          h,
          samples.valueAsNumber,
          file.value,
          Number(quality.value),
          signal,
          (rows) => {
            progress.max = h;
            progress.value = rows;
            status.textContent =
              "Tracing " +
              Math.round((100 * rows) / h) +
              "% · " +
              ((performance.now() - started) / 1000).toFixed(1) +
              " s";
          },
          maps,
        );
      } else if (!video)
        output = await image(viewport, w, h, file.value, Number(quality.value));
      signal.throwIfAborted();
      if (!output) throw Error("Render failed.");
      download(output, file.value);
      complete = true;
    } catch (error) {
      status.textContent =
        error instanceof Error ? error.message : "Render failed.";
    } finally {
      job = undefined;
      progress.hidden = true;
      run.disabled = controls.disabled = false;
      restore();
      if (complete || signal.aborted) dialog.close();
    }
  }
}
