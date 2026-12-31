import { firstTime, playbackFrame } from "./clip-playback.js";
import { clipSampler } from "./clip-layers.js";
import { load } from "./project.ts";
import { initialSettings } from "./types.ts";
import { createViewport } from "./viewport.ts";
import { startScripts } from "./script-runtime.ts";

const status = document.querySelector("span")!;
const play = document.querySelector("button")!;
const message = (text: string) => {
  status.textContent = text;
};
async function mount() {
  play.disabled = true;
  const response = await fetch("./scene.json");
  if (!response.ok)
    throw Error("Serve the extracted site over HTTP with its scene.json file.");
  const {
    name,
    items,
    settings = initialSettings,
  } = load(await response.text());
  const viewport = await createViewport(document.querySelector("canvas")!, {
    select() {},
    transform() {},
    stats() {},
    axes() {},
  });
  const show = (scene: typeof items) =>
    viewport.sync(scene, null, "select", false, {
      ...settings,
      helpers: false,
    });
  const pose = clipSampler(settings, items);
  const at = (time: number) => items.map((it) => pose(it, time));
  const initial = settings.activeClip ? at(firstTime(settings)) : items;
  show(initial);
  await viewport.ready();
  if (settings.editable) {
    const edit = document.querySelector("a")!;
    edit.hidden = false;
    edit.href = "./edit.html";
  }
  message(name);
  document.title = name;
  let raf = 0;
  let scripts: Awaited<ReturnType<typeof startScripts>> | undefined;
  let startup: AbortController | undefined;
  function stop(scene = initial) {
    startup?.abort();
    startup = undefined;
    cancelAnimationFrame(raf);
    scripts?.stop();
    scripts = undefined;
    play.textContent = "Play";
    show(scene);
  }
  play.disabled = false;
  play.onclick = async () => {
    if (scripts || startup) {
      stop();
      return;
    }
    startup = new AbortController();
    const { signal } = startup;
    play.textContent = "Cancel";
    try {
      const engine = await startScripts(items, message, settings.cameraId, {
        signal,
      });
      if (signal.aborted) {
        engine.stop();
        return;
      }
      startup = undefined;
      scripts = engine;
      play.textContent = "Stop";
      const start = performance.now();
      function frame(now: number) {
        const { elapsed, time, done } = playbackFrame(
          settings,
          (now - start) / 1000,
        );
        if (done) {
          stop(settings.activeClip ? at(time) : initial);
          return;
        }
        if (!scripts) return;
        show(scripts.step(time, at(time), elapsed));
        raf = requestAnimationFrame(frame);
      }
      raf = requestAnimationFrame(frame);
    } catch (e) {
      if (!signal.aborted) {
        message(String(e));
        stop();
      }
    }
  };
}
void mount().catch((e) => message(String(e)));
