import type { Application } from "fourJS/application";
import { SeededRandom } from "fourJS/core";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { SoftBody, SoftBodySystem } from "fourJS/physics-soft";
import { Renderable, Texture } from "fourJS/render";
import { Group, type Node, type PerspectiveCamera } from "fourJS/scene";
import { SpatialAudioPlugin } from "fourJS/scene/audio";
import { buildGlyphAtlas } from "fourJS/text";
import { Text } from "fourJS/text/node";
import { Label } from "fourJS/ui";
import { Model } from "../model.js";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Suspend cloth pennants beneath the crown and label the forward viewing deck. */
export function flags(app: Application, parent: Group) {
  const wind = v(5, -3, 0);
  const system = new SoftBodySystem({ gravity: wind });
  app.systems.register(system);
  const m = new Model();
  const gold = new LitMaterial({ color: [1, 0.65, 0.22, 1] });
  for (const side of [-1, 1]) {
    for (const x of [-4.34, -2.06]) {
      const z = 1.19 * side;
      m.beam(gold, v(x, 3.62, z), v(x, 6.33, z), 0.04);
      m.ball(gold, v(x, 6.45, z), 0.11);
      m.beam(gold, v(x, 6.3, z - 0.21), v(x, 6.3, z + 0.21), 0.025);
      const cloth = new SoftBody({
        kind: "cloth",
        columns: 6,
        rows: 19,
        width: 0.4,
        height: 1.95,
        pinned: [0, 1, 2, 3, 4, 5],
        damping: 2.8,
      });
      const ribbon = new Renderable(
        cloth.geometry,
        new LitMaterial({ side: "double", color: [1, 0.15, 0.32, 1] }),
      );
      ribbon.position.set(x, 6.3, z);
      ribbon.rotation.setFromAxisAngle(v(0, 1, 0), Math.PI / 2);
      ribbon.addComponent(cloth);
      parent.add(ribbon);
      system.track(cloth);
    }
  }
  m.finish(parent);
  const atlas = buildGlyphAtlas();
  const label = new Label({ name: "port", atlas, text: "SKYREEF", size: 0.22 });
  const texture = new Texture({ ...atlas, filter: "nearest" });
  const ink = new UnlitMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    color: [1, 0.9, 0.57, 1],
  });
  const sign = new Text(atlas, ink, { text: label.text, size: label.size });
  sign.position.x = -(label.textLayout?.width ?? 0) / 2;
  label.add(sign);
  label.transformAuthority = "manual";
  label.position.set(-3.2, 4.15, 1.84);
  parent.add(label);
  return {
    setWind(t: number, charge: number) {
      wind.set(
        5 + charge * 10,
        -4 + Math.cos(3 * t) * 1.5,
        2.4 * Math.sin(t * 2.3),
      );
    },
    dispose() {
      texture.dispose();
      ink.dispose();
    },
  };
}

/** Generate a spatial wind gust from filtered noise after a user gesture. */
export function windSound(camera: PerspectiveCamera, source: Node) {
  const ctx = new AudioContext();
  const plugin = new SpatialAudioPlugin(camera, ctx.listener, ctx);
  const emitter = ctx.createPanner();
  emitter.refDistance = 20;
  emitter.connect(ctx.destination);
  plugin.attach(source, emitter);
  const buffer = ctx.createBuffer(1, 4 * ctx.sampleRate, ctx.sampleRate);
  const random = new SeededRandom(571);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = random.nextRange(-1, 1);
  const stream = ctx.createBufferSource();
  stream.buffer = buffer;
  stream.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 280;
  const level = ctx.createGain();
  level.gain.value = 0.28;
  stream.connect(filter).connect(level).connect(emitter);
  stream.start();
  return {
    update(charge: number, paused: boolean) {
      plugin.update();
      level.gain.setTargetAtTime(paused ? 0 : 0.29, ctx.currentTime, 0.12);
      filter.frequency.setTargetAtTime(
        295 + charge * 1390,
        ctx.currentTime,
        0.15,
      );
    },
    dispose() {
      stream.stop();
      plugin.uninstall();
      emitter.disconnect();
      void ctx.close();
    },
  };
}
