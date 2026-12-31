import { cameraLens } from "./camera-lens.js";
import { hasPaint, paintHex, paintRGB } from "./motion.js";
import type { Item, Vec } from "./types.js";
import frameSource from "./script-host.html?raw";
import workerSource from "./playback-worker.js?raw";

/** Playback returns transient transforms and appearance. It never changes a project or its history. */
export interface ScriptPlayback {
  /** Elapsed seconds continue across loops, while time follows the playhead. */
  step(time: number, animatedItems?: readonly Item[], elapsed?: number): Item[];
  /** Wait for this precise frame during image or video rendering. */
  sample(
    time: number,
    animatedItems?: readonly Item[],
    elapsed?: number,
  ): Promise<Item[]>;
  stop(): void;
}

const events = [
  "init",
  "start",
  "stop",
  "update",
  "keydown",
  "keyup",
  "blur",
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
];

// Only the isolated worker receives this text. Page and frame code stay static.
function program(sources: string[][], api: string) {
  const handlers = events
    .map((name) => name + ":typeof " + name + '==="function"?' + name + ":null")
    .join(",");
  const groups = sources.map((group) => {
    const scripts = group.map(
      (source) => "function(){\n" + source + "\nreturn {" + handlers + "};\n}",
    );
    return "[" + scripts.join(",") + "]";
  });
  return (
    '"use strict";\n' +
    api +
    "\n" +
    workerSource +
    "\nconst behaviors=[" +
    groups.join(",") +
    "];"
  );
}

// Expose only viewport input during playback, never keys typed into editor fields.
function capture(signal: AbortSignal, viewport: HTMLCanvasElement | null) {
  const queue: Record<string, string | number | boolean>[] = [];
  for (const name of [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
  ] as const) {
    document.addEventListener(
      name,
      (event) => {
        if (!viewport || event.target !== viewport) return;
        const last = queue.at(-1);
        if (
          name === "pointermove" &&
          last?.type === name &&
          last.pointerId === event.pointerId
        )
          queue.pop();
        if (queue.length >= 32) return;
        const width = Math.max(1, viewport.clientWidth),
          height = Math.max(1, viewport.clientHeight);
        queue.push({
          type: event.type,
          clientX: event.clientX,
          clientY: event.clientY,
          width,
          height,
          nx: event.offsetX / width,
          ny: event.offsetY / height,
          x: event.offsetX,
          y: event.offsetY,
          button: event.button,
          buttons: event.buttons,
          pointerId: event.pointerId,
          pointerType: event.pointerType,
        });
      },
      { signal },
    );
  }
  window.addEventListener(
    "blur",
    () => {
      queue.splice(0, queue.length, { type: "blur" });
    },
    { signal },
  );
  for (const name of ["keydown", "keyup"] as const) {
    document.addEventListener(
      name,
      (event) => {
        const target = event.target;
        if (
          (target !== document.body && target !== viewport) ||
          document.querySelector("dialog[open],.menu") ||
          queue.length >= 32
        )
          return;
        if (event.key === " " || event.key.startsWith("Arrow"))
          event.preventDefault();
        queue.push({
          type: event.type,
          key: event.key,
          code: event.code,
          shiftKey: event.shiftKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          metaKey: event.metaKey,
          repeat: event.repeat,
        });
      },
      { signal, capture: true },
    );
  }
  return queue;
}

// Keep the fixed packet layout in sync with playback-worker.js and script-host.html.
const stride = 14;
type PreviewPaint = { rgb: Vec; opacity: number } | undefined;
type PreviewLight = { rgb: Vec; intensity: number } | undefined;
type PreviewCamera =
  { perspective: boolean; fov: number; zoom: number } | undefined;

function valid(
  data: unknown,
  paints: PreviewPaint[],
  lights: PreviewLight[],
  cameras: PreviewCamera[],
): data is Float64Array {
  return (
    data instanceof Float64Array &&
    data.length === paints.length * stride &&
    data.byteLength === data.buffer.byteLength &&
    data.every((value, index) => {
      if (!Number.isFinite(value)) return false;
      const column = index % stride;
      if (column < 3) return Math.abs(value) <= 10000;
      if (column < 6) return Math.abs(value) <= 1e6;
      if (column < 9) return value >= 0.001 && value <= 1000;
      if (column === 9) return value === 0 || value === 1;
      const row = Math.floor(index / stride);
      if (paints[row]) return value >= 0 && value <= 1;
      if (lights[row]) {
        return column === 13
          ? value >= 0 && value <= 10000
          : value >= 0 && value <= 1;
      }
      const cam = cameras[row];
      if (cam) {
        if (column === 10)
          return cam.perspective ? value >= 1 && value <= 179 : value === 0;
        if (column === 11) return value >= 0.01 && value <= 100;
        return value === 0;
      }
      return value === 0;
    })
  );
}

// Apply the script's delta over any keyframed transforms at the current time.
function compose(
  item: Item,
  original: Item,
  data: Float64Array,
  index: number,
  paint: PreviewPaint,
  light: PreviewLight,
  camera: PreviewCamera,
): Item {
  const offset = index * stride;
  const vector = (read: (i: number) => number): Vec => [
    read(0),
    read(1),
    read(2),
  ];
  const result: Item = {
    ...item,
    position: vector((i) =>
      Math.max(
        -10000,
        Math.min(
          10000,
          item.position[i] + data[offset + i] - original.position[i],
        ),
      ),
    ),
    rotation: vector(
      (i) =>
        (item.rotation[i] +
          (data[offset + 3 + i] * 180) / Math.PI -
          original.rotation[i]) %
        360,
    ),
    scale: vector((i) =>
      Math.max(
        0.001,
        Math.min(
          1000,
          (item.scale[i] * data[offset + 6 + i]) / original.scale[i],
        ),
      ),
    ),
    visible:
      !!data[offset + 9] === original.visible
        ? item.visible
        : !!data[offset + 9],
  };
  // The worker owns its preview copy across frames. Leave untouched channels
  // on their animated values, including sub-swatch precision and stepped keys.
  const tinted = paint?.rgb.some((v, i) => v !== data[offset + 10 + i]);
  const faded = paint && paint.opacity !== data[offset + 13];
  if (tinted || faded || result.visible !== item.visible) {
    const { visible, opacity, color } = original;
    result.sampledAppearance = {
      base: { visible, opacity, color },
      ...item.sampledAppearance,
    };
    if (tinted) {
      const channels = vector((i) => data[offset + 10 + i]);
      result.sampledAppearance.rgb = channels;
      result.color = paintHex(channels);
    }
    if (faded) result.opacity = data[offset + 13];
  }
  if (light) {
    const lightTinted = light.rgb.some((v, i) => v !== data[offset + 10 + i]);
    const lightScaled = light.intensity !== data[offset + 13];
    if (lightTinted) {
      const channels = vector((i) => data[offset + 10 + i]);
      result.color = paintHex(channels);
    }
    if (lightScaled) {
      result.light = { ...item.light, intensity: data[offset + 13] };
    }
  }
  if (camera) {
    const fovChanged = camera.perspective && camera.fov !== data[offset + 10];
    const zoomChanged = camera.zoom !== data[offset + 11];
    if (fovChanged || zoomChanged) {
      result.camera = {
        ...item.camera,
        ...(fovChanged ? { fov: data[offset + 10] } : {}),
        ...(zoomChanged ? { zoom: data[offset + 11] } : {}),
      };
    }
  }
  return result;
}

// Dynamic imports cannot be canceled. Stop waiting, and never attach their
// eventual result to a playback request that was stopped or superseded.
async function loadApi(signal?: AbortSignal) {
  let timer = 0;
  let cancel!: () => void;
  const interrupted = new Promise<undefined>((resolve) => {
    cancel = () => resolve(undefined);
    signal?.addEventListener("abort", cancel, { once: true });
    timer = window.setTimeout(cancel, 4000);
  });
  try {
    return await Promise.race([
      import("./playback-api.js?raw").then((module) => module.default),
      interrupted,
    ]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

/** Start one opt-in, isolated worker for this preview. Time is in seconds at the host boundary. */
export async function startScripts(
  items: readonly Item[],
  report: (message: string) => void,
  cameraId?: string | null,
  { signal, aspect }: { signal?: AbortSignal; aspect?: number } = {},
): Promise<ScriptPlayback> {
  const idle: ScriptPlayback = {
    step: (_time, animated = items) => [...animated],
    sample: (_time, animated = items) => Promise.resolve([...animated]),
    stop() {},
  };
  // Capture only the approved script bodies. Loading the worker is asynchronous.
  const sources = items.map((it) => it.scripts?.map((s) => s.source) ?? []);
  const scripts = sources.flat();
  if (!scripts.length || signal?.aborted) return idle;
  if (
    scripts.length > 64 ||
    scripts.reduce((sum, s) => sum + s.length, 0) > 524288
  ) {
    report("Script playback supports up to 64 scripts and 512 KiB of source.");
    return idle;
  }
  if (
    !window.confirm(
      "Run the JavaScript attached to this project? Only allow scripts you trust. Scripts can read playback controls and change the preview. Cancel continues without scripts.",
    )
  )
    return idle;

  const indices = new Map(items.map((it, i) => [it.id, i]));
  const paints = items.map((item) =>
    hasPaint(item)
      ? { rgb: paintRGB(item), opacity: item.opacity ?? 1 }
      : undefined,
  );
  const lightStates: PreviewLight[] = items.map((item) =>
    item.kind.endsWith(" Light")
      ? { rgb: paintRGB(item), intensity: item.light?.intensity ?? 1 }
      : undefined,
  );
  const cameraStates: PreviewCamera[] = items.map((item) => {
    if (
      item.kind !== "Perspective Camera" &&
      item.kind !== "Orthographic Camera"
    )
      return undefined;
    const lens = cameraLens(item.camera, 1);
    return {
      perspective: item.kind === "Perspective Camera",
      fov: lens.fov,
      zoom: lens.zoom,
    };
  });
  let api: string | undefined;
  try {
    api = await loadApi(signal);
  } catch {
    if (!signal?.aborted)
      report("Script playback could not load the fourJS runtime.");
    return idle;
  }
  if (signal?.aborted) return idle;
  if (api === undefined) {
    report("Script playback timed out loading the fourJS runtime.");
    return idle;
  }
  const viewport = document.querySelector("canvas");
  // Offline renders keep their requested aspect, even if the editor is resized.
  const viewAspect = () =>
    aspect ?? (viewport?.width || 1) / (viewport?.height || 1);
  if (viewport && !document.querySelector("dialog[open]")) {
    if (viewport.tabIndex < 0) viewport.tabIndex = 0;
    viewport.focus({ preventScroll: true });
  }
  // Focusing the canvas can commit a pending inspector edit and stop playback.
  if (signal?.aborted) return idle;
  const frame = document.createElement("iframe");
  frame.sandbox.add("allow-scripts");
  frame.hidden = true;
  frame.title = "Script playback";
  const { port1: port, port2 } = new MessageChannel();
  const abort = new AbortController();
  const queue = capture(abort.signal, viewport);
  let result: Float64Array | undefined;
  let previous: number | undefined;
  let pending: Promise<void> | undefined;
  let reply: () => void = () => {};
  let closing = false;
  let stopped = false;
  let timer = 0;

  function dispose() {
    stopped = true;
    abort.abort();
    clearTimeout(timer);
    port.postMessage(null);
    port.close();
    frame.remove();
    reply();
  }

  let ready!: () => void;
  const started = new Promise<void>((resolve) => {
    ready = resolve;
  });
  function fail(message: string) {
    if (!stopped) report(message);
    dispose();
    ready();
  }
  function deadline(ms: number) {
    clearTimeout(timer);
    timer = window.setTimeout(() => fail("Script playback timed out."), ms);
  }
  function request(packet: object) {
    pending = new Promise<void>((resolve) => {
      reply = resolve;
    });
    port.postMessage(packet);
    deadline(1500);
  }

  function sendStop() {
    closing = true;
    request({ stop: true });
    deadline(250);
  }
  function advance(time: number, elapsed: number) {
    const delta = Math.max(0, elapsed - (previous ?? elapsed)) * 1000;
    previous = elapsed;
    request({
      time: time * 1000,
      delta,
      input: queue.splice(0),
      aspect: viewAspect(),
    });
  }
  function output(animated: readonly Item[]) {
    if (stopped) return [...animated];
    return animated.map((item) => {
      const i = indices.get(item.id);
      return result && i !== undefined
        ? compose(
            item,
            items[i],
            result,
            i,
            paints[i],
            lightStates[i],
            cameraStates[i],
          )
        : item;
    });
  }
  port.onmessage = (event: MessageEvent<unknown>) => {
    clearTimeout(timer);
    if (stopped) {
      if (closing || event.data === null) dispose();
      else sendStop();
      return;
    }
    if (!pending || !valid(event.data, paints, lightStates, cameraStates)) {
      fail(
        "Script playback stopped. Check your code, transform and material values.",
      );
      return;
    }
    result = event.data;
    pending = undefined;
    reply();
    ready();
  };
  frame.onload = () => {
    if (stopped) return;
    if (
      items.length !== sources.length ||
      items.some(
        (it, i) =>
          indices.get(it.id) !== i ||
          (it.scripts?.length ?? 0) !== sources[i].length ||
          it.scripts?.some((script, j) => script.source !== sources[i][j]),
      )
    ) {
      fail(
        "Project scripts changed. Restart playback to review and allow them.",
      );
      return;
    }
    frame.contentWindow?.postMessage(program(sources, api), "*", [port2]);
    const aspect = viewAspect();
    request({
      cameraId,
      aspect,
      objects: items.map(
        (
          {
            id,
            parentId,
            kind,
            name,
            position,
            rotation,
            scale,
            visible,
            camera,
          },
          index,
        ) => ({
          paint: paints[index],
          light: lightStates[index],
          camera:
            kind === "Perspective Camera" || kind === "Orthographic Camera"
              ? cameraLens(camera, aspect)
              : undefined,
          id,
          parentId,
          kind,
          name,
          position,
          rotation,
          scale,
          visible,
        }),
      ),
    });
  };
  function cancelStart() {
    dispose();
    ready();
  }
  signal?.addEventListener("abort", cancelStart, { once: true });
  deadline(4000);
  frame.srcdoc = frameSource;
  document.body.append(frame);
  await started;
  signal?.removeEventListener("abort", cancelStart);

  return {
    step(time, animated = items, elapsed = time) {
      if (!stopped && !pending) advance(time, elapsed);
      return output(animated);
    },
    async sample(time, animated = items, elapsed = time) {
      if (pending) await pending;
      if (!stopped) {
        advance(time, elapsed);
        await pending;
      }
      return output(animated);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      abort.abort();
      if (pending) deadline(250);
      else sendStop();
    },
  };
}
