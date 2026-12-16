import type { Application } from "fourJS/application";
import { SeededRandom } from "fourJS/core";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { SoftBody, SoftBodySystem } from "fourJS/physics-soft";
import { Renderable, Texture } from "fourJS/render";
import type { Node, PerspectiveCamera } from "fourJS/scene";
import { SpatialAudioPlugin } from "fourJS/scene/audio";
import { buildGlyphAtlas } from "fourJS/text";
import { Text } from "fourJS/text/node";
import { Label } from "fourJS/ui";

/** Position the gate identifier and simulate the flexible solar sails in the drive wash. */
export function rig(app: Application) {
  const atlas = buildGlyphAtlas();
  const id = new Label({
    name: "gate-id",
    text: "PERIAPSIS   /   07",
    atlas,
    size: 0.099,
  });
  const ink = new UnlitMaterial({
    map: new Texture({ ...atlas, filter: "nearest" }),
    transparent: true,
    depthWrite: false,
    color: [0.76, 0.98, 1, 1],
  });
  const decal = new Text(atlas, ink, { text: id.text, size: id.size });
  decal.position.x = -(id.textLayout?.width ?? 0) / 2;
  id.add(decal);
  id.transformAuthority = "manual";
  id.position.set(0, -1.96, 0.65);
  app.scene.add(id);
  const wash = new Vector3(0, 0, -0.1);
  const system = new SoftBodySystem({ gravity: wash });
  app.systems.register(system);
  [-1, 1].forEach((side) => {
    const body = new SoftBody({
      kind: "cloth",
      columns: 12,
      rows: 17,
      width: 0.42,
      height: 1.26,
      pinned: Array.from({ length: 12 }, (_, i) => i),
      damping: 2.2,
    });
    const sail = new Renderable(
      body.geometry,
      new LitMaterial({ side: "double", color: [0.97, 0.41, 0.095, 1] }),
    );
    sail.position.set(side * 2.46, 0.24, -0.1);
    sail.rotation.setFromAxisAngle(new Vector3(0, 1, 0), side * -0.48);
    sail.addComponent(body);
    app.scene.add(sail);
    system.track(body);
  });
  const initial = system.createSnapshot();
  return {
    drive(t: number, power: number) {
      wash.set(
        0.55 * Math.sin(2 * t),
        -0.46 + 0.46 * Math.cos(t * 3),
        -1 - 2 * power,
      );
    },
    reset() {
      system.restoreSnapshot(initial);
    },
  };
}

/** A short, spatially positioned noise burst for a drive pulse. */
export function driveAudio(camera: PerspectiveCamera, gate: Node) {
  const context = new AudioContext();
  const space = new SpatialAudioPlugin(camera, context.listener, context);
  const pan = context.createPanner();
  pan.refDistance = 5;
  pan.connect(context.destination);
  space.attach(gate, pan);
  const noise = context.createBuffer(
    1,
    Math.floor(context.sampleRate * 1.5),
    context.sampleRate,
  );
  const samples = noise.getChannelData(0);
  const random = new SeededRandom(51);
  for (let i = 0; i < samples.length; i++) samples[i] = random.nextRange(-1, 1);
  return {
    update: () => space.update(),
    pulse() {
      const now = context.currentTime;
      const source = context.createBufferSource();
      source.buffer = noise;
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(130, now);
      filter.frequency.exponentialRampToValueAtTime(1700, now + 0.13);
      filter.frequency.exponentialRampToValueAtTime(80, now + 1.45);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.3, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);
      source.connect(filter).connect(gain).connect(pan);
      source.start();
    },
    dispose() {
      space.uninstall();
      pan.disconnect();
      void context.close();
    },
  };
}
