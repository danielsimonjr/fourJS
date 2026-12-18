// Public workspace exports, resolved to built packages. No compatibility shim.
import { Application } from "fourJS";
import {
  Group,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransform,
} from "fourJS/scene";
import { BufferGeometry } from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import { Mesh, NullRenderer } from "fourJS/render";
import { Vector3 } from "fourJS/math";
import { fixture } from "./babylon-scene.mjs";

/** Start the two-target scene and expose its controls, world positions and disposal hook. */
export async function createRig() {
  const renderer = new NullRenderer();
  const camera = new OrthographicCamera({
    left: -4,
    right: 6,
    bottom: -3,
    top: 7,
    near: 0.1,
    far: 20,
  });
  const app = new Application({
    renderer,
    views: [createFullscreenViewport(camera)],
  });
  const rig = new Group();
  rig.name = fixture.parent.name;
  rig.position.set(...fixture.parent.translation);
  rig.scale.set(...fixture.parent.scale);
  app.scene.add(rig);
  const geometry = new BufferGeometry({
    positions: new Float32Array(fixture.positions),
    indices: new Uint16Array([0, 1, 2]),
  });
  const materials = new Map(
    fixture.materials.map((name, i) => [
      name,
      new UnlitMaterial({ color: i ? [0, 1, 0, 1] : [1, 0, 0, 1] }),
    ]),
  );
  const nodes = fixture.targets.map((name, i) => {
    const mesh = new Mesh(geometry, materials.get(fixture.materials[i]));
    mesh.name = name;
    mesh.position.setZ(i * 2);
    rig.add(mesh);
    return mesh;
  });
  const controls = { speed: 1 };
  const off = app.on("update", (time) => {
    const travel = controls.speed * time.deltaTime;
    nodes[0].position.setX(nodes[0].position.x + travel);
    nodes[1].position.setX(nodes[1].position.x - travel);
  });
  function dispose() {
    off();
    app.dispose();
    renderer.dispose();
    geometry.dispose();
    for (const material of materials.values()) material.dispose();
  }
  try {
    await app.initialize();
    app.start();
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    app,
    renderer,
    controls,
    nodes,
    dispose,
    positions: () =>
      nodes.map((node) =>
        new Vector3()
          .setFromMatrixPosition(resolveWorldTransform(node))
          .toArray(),
      ),
  };
}
