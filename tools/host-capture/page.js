import { Group, Scene } from "@fourjs/scene";
import {
  bindGestures,
  dispatchPointerEvent,
  ScenePointerEvent,
} from "@fourjs/input";
import { startWebXRPresentation } from "fourJS";
import { WebglRenderer } from "@fourjs/render-webgl";
import { Mesh } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { SpatialAudioPlugin } from "fourJS/scene/audio";

const get = (selector) => document.querySelector(selector);
const events = [];
function record(type, data = {}) {
  const event = { time: new Date().toISOString(), type, ...data };
  events.push(event);
  get("pre").textContent = JSON.stringify(event, null, 2);
}
record("ready", {
  ...BUILD_INFO,
  browser: navigator.userAgent,
  pixelRatio: devicePixelRatio,
  orientation: screen.orientation?.type,
});
get("#save").onclick = () => {
  const link = document.createElement("a");
  link.download = "fourjs-host.json";
  link.href = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify(
          { ...BUILD_INFO, notes: get("textarea").value, events },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

const canvas = get("canvas"),
  target = new Group();
let scale = 1,
  rotation = 0,
  updates = 0;
target.on("pinch", (e) => {
  scale *= e.sample.scale;
  updates++;
});
target.on("rotate", (e) => {
  rotation += e.sample.radians;
  updates++;
});
let detach,
  aspect,
  detached = false;
get("#detach").onclick = () => {
  detached = true;
  detach?.();
  record("detached");
};
for (const type of [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
]) {
  canvas.addEventListener(type, (e) => {
    if (e.pointerType !== "touch") return;
    const { width, height, left, top } = canvas.getBoundingClientRect();
    // Use the same fractional CSS bounds as the normalized coordinates.
    // A rotation invalidates any contacts sampled in the previous aspect.
    if (!detached && aspect !== width / height) {
      detach?.();
      aspect = width / height;
      detach = bindGestures(target, aspect);
    }
    const ndcX = (2 * (e.clientX - left)) / width - 1,
      ndcY = 1 - (2 * (e.clientY - top)) / height;
    dispatchPointerEvent(
      new ScenePointerEvent({
        type,
        pointerId: e.pointerId,
        ndcX,
        ndcY,
        target,
      }),
      [target],
    );
    record(type, {
      id: e.pointerId,
      trusted: e.isTrusted,
      ndcX,
      ndcY,
      width,
      height,
      scale,
      rotation,
      updates,
    });
  });
}

const start = get("#start"),
  end = get("#end");
start.onclick = async () => {
  start.disabled = true;
  let stage = "requestSession",
    session,
    renderer,
    presentation,
    frames = 0;
  try {
    const requiredFeatures = ["local-floor"];
    record(stage, { requiredFeatures });
    session = await navigator.xr.requestSession("immersive-vr", {
      requiredFeatures,
    });
    record("session", { features: session.enabledFeatures ?? null });
    stage = "renderer";
    renderer = new WebglRenderer();
    await renderer.initialize({ canvas: document.createElement("canvas") });
    const scene = new Scene();
    const plane = new Mesh(
      planeGeometry({ width: 1, height: 1 }),
      new UnlitMaterial({ color: [0, 1, 0, 1] }),
    );
    plane.transform.position.set(0, 1.5, -2);
    scene.add(plane);
    stage = "presentation";
    presentation = await startWebXRPresentation({
      scene,
      session,
      renderer,
      referenceSpaceType: "local-floor",
      onInput({ type, controller: { source } }) {
        record(type, { hand: source.handedness, profiles: source.profiles });
      },
      onFrame(time, frame, views) {
        if (++frames === 1) record("tracked", { views: views.length });
      },
    });
    function finish() {
      end.disabled = true;
      const atExit = frames;
      setTimeout(() => {
        record("exit", {
          atExit,
          frames,
          active: presentation.active,
          controllers: presentation.controllers.size,
        });
        renderer.dispose();
        start.disabled = false;
      }, 1000);
    }
    if (!presentation.active) return finish();
    session.addEventListener("end", finish, { once: true });
    end.disabled = false;
    end.onclick = async () => {
      record("end requested");
      try {
        await presentation.end();
      } catch (error) {
        record("end failed", { error: error.name });
      }
    };
  } catch (error) {
    record("failure", { stage, error: error.name });
    if (session) await session.end().catch(() => {});
    renderer?.dispose();
    start.disabled = false;
  }
};

const audio = get("#audio");
audio.onclick = async () => {
  audio.disabled = true;
  let context, route;
  try {
    context = new AudioContext();
    await context.resume();
    record(context.state, { rate: context.sampleRate });
    const plugin = new SpatialAudioPlugin(
      new Group(),
      context.listener,
      context,
    );
    const source = new Group(),
      tone = context.createOscillator(),
      gain = context.createGain();
    gain.gain.value = 0.025;
    const splitter = context.createChannelSplitter(2);
    const meters = [0, 1].map((channel) => {
      const meter = context.createAnalyser();
      splitter.connect(meter, channel);
      return meter;
    });
    route = plugin.createPanner(source, gain, (p) => {
      p.panningModel = "equalpower";
      p.distanceModel = "inverse";
      p.refDistance = p.rolloffFactor = 1;
    });
    gain.connect(splitter);
    tone.connect(route.panner);

    gain.connect(context.destination);
    tone.start();
    async function measure(type) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      const rms = meters.map((meter) => {
        const samples = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(samples);
        return Math.sqrt(
          samples.reduce((sum, x) => sum + x * x, 0) / samples.length,
        );
      });
      record(type, { rms, state: context.state });
    }
    for (const [name, x, z] of [
      ["left", -1, 0],
      ["right", 1, 0],
      ["near", 0, -1],
      ["far", 0, -4],
    ]) {
      source.transform.position.set(x, 0, z);
      plugin.update();
      await measure(name);
    }
    await context.suspend();
    record(context.state);
    source.transform.position.set(-1, 0, 0);
    await context.resume();
    plugin.update();
    await measure("resumed");
    route.dispose();
    source.transform.position.set(1, 0, 0);
    plugin.update();
    record("disposed", { positionX: route.panner.positionX.value });
    await measure("silent");
    tone.stop();
  } catch (error) {
    record("audio failure", { error: error.name });
  } finally {
    if (context) {
      await context.close();
      record(context.state);
    }
    audio.disabled = false;
  }
};
