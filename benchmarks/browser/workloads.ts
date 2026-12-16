import { Scene, resolveWorldTransforms } from "@fourjs/scene";
import { Rectangle, Sprite, Texture, Mesh } from "@fourjs/render";
import { SpriteMaterial, LitMaterial, UnlitMaterial } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { ParticleEmitter, ParticleRenderable } from "@fourjs/particles";
import { Text } from "fourJS";
import { buildGlyphAtlas } from "@fourjs/text";
import { Panel, Button } from "@fourjs/ui";
import { PhysicsWorld, RigidBody, Collider } from "@fourjs/physics";
import { Rapier2dAdapter } from "@fourjs/physics-rapier";
import { Box2dAdapter } from "@fourjs/physics-box2d";
import { Vector2, Vector3 } from "@fourjs/math";
import { Timeline, tween } from "@fourjs/animation";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import type { WebglRenderer } from "@fourjs/render-webgl";
import type { Options } from "./cases.ts";

const dt = 1 / 60;
/** Build the scenario and return its fixed-step update, verification and teardown hooks. */
export async function workload(
  { scenario, count, solver }: Options,
  renderer: WebgpuRenderer | WebglRenderer,
) {
  const scene = new Scene();
  const material = new UnlitMaterial({ color: [1, 0.65, 0.3, 1] });
  const columns = Math.ceil(Math.sqrt((count * 16) / 9));
  const rows = Math.ceil(count / columns);
  const w = 16 / columns,
    h = 9 / rows;
  function place(node: Rectangle | Sprite | Mesh, i: number) {
    node.position.set(
      -8 + ((i % columns) + 0.5) * w,
      4.5 - (Math.floor(i / columns) + 0.5) * h,
      0,
    );
    scene.add(node);
  }
  let update: (frame: number) => void = () => {};
  let dispose: () => void = () => {};
  let expectedId = "";
  let check: () => boolean = () => true;
  switch (scenario) {
    case "texture": {
      const data = new Uint8Array(count * count * 4).fill(255);
      const texture = new Texture({ width: count, height: count, data });
      scene.add(
        new Sprite(new SpriteMaterial({ texture }), { width: 8, height: 8 }),
      );
      update = (frame) => {
        data.fill(frame % 2 ? 255 : 160);
        texture.markDirty();
      };
      break;
    }
    case "pick": {
      const target = new Rectangle({ material, width: 4, height: 4 });
      expectedId = target.id;
      scene.add(target);
      break;
    }
    case "meshes": {
      const geometry = planeGeometry({ width: w * 0.8, height: h * 0.8 });
      scene.ambientLight.fill(1);
      const lit = new LitMaterial({ color: [1, 0.5, 0.3, 1] });
      for (let i = 0; i < count; i++) place(new Mesh(geometry, lit), i);
      break;
    }
    case "sprites": {
      const spriteMaterial = new SpriteMaterial({
        texture: new Texture({
          width: 1,
          height: 1,
          data: new Uint8Array([255, 128, 32, 255]),
        }),
      });
      for (let i = 0; i < count; i++)
        place(
          new Sprite(spriteMaterial, { width: w * 0.8, height: h * 0.8 }),
          i,
        );
      break;
    }
    case "shapes":
    case "sparse":
    case "idle": {
      const changed: Rectangle[] = [];
      for (let i = 0; i < count; i++) {
        const node = new Rectangle({
          material,
          width: w * 0.8,
          height: h * 0.8,
        });
        place(node, i);
        if (i % 100 === 0) changed.push(node);
      }
      if (scenario === "sparse")
        update = (frame) => {
          for (const node of changed)
            node.position.setX(
              node.position.x + (frame % 2 ? 1 : -1) * w * 0.1,
            );
        };
      break;
    }
    case "ui": {
      const root = new Panel({
        width: 16,
        height: 9,
        layout: { type: "flex", direction: "column" },
      });
      root.transformAuthority = "manual";
      root.position.set(-8, 4.5, 0);
      scene.add(root);
      for (let row = 0; row < rows; row++) {
        const strip = new Panel({
          width: 16,
          height: h,
          layout: { type: "flex", direction: "row" },
        });
        root.add(strip);
        for (let col = 0; col < columns && row * columns + col < count; col++) {
          const button = new Button({ width: w, height: h });
          const face = new Rectangle({
            material,
            width: w * 0.8,
            height: h * 0.8,
          });
          face.position.set(w / 2, -h / 2, 0);
          button.add(face);
          strip.add(button);
        }
      }
      update = () => root.layout();
      break;
    }
    case "glyphs": {
      const atlas = buildGlyphAtlas();
      const ink = new UnlitMaterial({
        map: new Texture({ ...atlas, filter: "nearest" }),
        transparent: true,
      });
      const labels: Text[] = [];
      const perLine = 100;
      const size = Math.min(0.14, 8 / Math.ceil(count / perLine));
      const contents = ["A".repeat(perLine), "B".repeat(perLine)];
      for (let i = 0; i < count; i += perLine) {
        const label = new Text(atlas, ink, { text: contents[0], size });
        label.position.set(-7.8, 4 - labels.length * size, 0);
        scene.add(label);
        labels.push(label);
      }
      update = (frame) => {
        for (const label of labels) label.text = contents[(frame + 1) % 2];
      };
      check = () =>
        labels.reduce((n, label) => n + label.text.length, 0) === count;
      break;
    }
    case "cpuParticles":
    case "gpuParticles": {
      const gpu = scenario === "gpuParticles";
      const emitter = new ParticleEmitter({
        maxParticles: count,
        simulation: gpu ? "gpu" : "cpu",
        seed: 8128,
        emissionRate: 0,
        lifetime: { min: 120, max: 120 },
        initialSpeed: { min: 0.25, max: 1 },
        size: { start: 0.04, end: 0.04 },
        spreadAngle: Math.PI,
      });
      const node = new ParticleRenderable(emitter);
      if (gpu && renderer instanceof WebgpuRenderer)
        emitter.bindGpuSimulation(
          renderer.createParticleSimulation({
            systemId: node.id,
            capacity: count,
          }),
        );
      scene.add(node);
      emitter.emit(count);
      update = (frame) => emitter.step(dt, frame * dt);
      check = () => emitter.particleCount === count;
      break;
    }
    case "bodies":
    case "mixed": {
      const world = new PhysicsWorld({
        dimension: "2d",
        adapter:
          solver === "rapier" ? new Rapier2dAdapter() : new Box2dAdapter(),
        gravity: new Vector3(0, -0.03, 0),
        sleeping: { enabled: false },
      });
      await world.initialize();
      for (let i = 0; i < count; i++) {
        const node = new Rectangle({
          material,
          width: w * 0.6,
          height: h * 0.6,
        });
        place(node, i);
        node.transformAuthority = "physics";
        node.addComponent(new RigidBody({ type: "dynamic" }));
        node.addComponent(
          new Collider({
            shape: {
              type: "rectangle",
              halfExtents: new Vector2(w * 0.3, h * 0.3),
            },
          }),
        );
        world.addBody(node);
      }
      const first = scene.children[0],
        initial = first.position.y;
      const timeline = new Timeline();
      let animated = () => true;
      let animateFrame = (_frame: number) => {};
      if (scenario === "mixed") {
        const marker = new Rectangle({
          width: 0.5,
          height: 0.5,
          material: new UnlitMaterial({ color: [0, 1, 1, 1] }),
        });
        marker.position.setX(-4);
        scene.add(marker);
        timeline.at(0, tween(marker.position, { x: 4 }, 2).yoyo().repeat(100));
        timeline.play();
        animateFrame = (frame) => {
          timeline.seek((frame + 1) * dt);
          marker.transform.markDirty();
        };
        animated = () => marker.position.x > -4;
      }
      update = (frame) => {
        world.step(dt);
        world.dispatchEvents();
        animateFrame(frame);
      };
      check = () =>
        animated() && world.size === count && first.position.y < initial;
      dispose = () => world.dispose();
      break;
    }
  }
  resolveWorldTransforms(scene);
  return { scene, update, check, dispose, expectedId };
}
