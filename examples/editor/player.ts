import { pose } from "./motion.ts";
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
  show(items);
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
  function stop() {
    cancelAnimationFrame(raf);
    scripts?.stop();
    scripts = undefined;
    play.textContent = "Play";
    show(items);
  }
  play.disabled = false;
  play.onclick = async () => {
    if (scripts) {
      stop();
      return;
    }
    play.disabled = true;
    try {
      scripts = await startScripts(items, message);
      play.textContent = "Stop";
      const start = performance.now();
      function frame(now: number) {
        const elapsed = Math.max(
          0,
          ((now - start) / 1000) * settings.timeScale,
        );
        if (!settings.loop && elapsed >= settings.duration) {
          stop();
          return;
        }
        const time = elapsed % settings.duration;
        if (!scripts) return;
        show(
          scripts.step(
            time,
            items.map((it) => pose(it, time)),
            elapsed,
          ),
        );
        raf = requestAnimationFrame(frame);
      }
      raf = requestAnimationFrame(frame);
    } catch (e) {
      message(String(e));
      stop();
    } finally {
      play.disabled = false;
    }
  };
}
void mount().catch((e) => message(String(e)));
