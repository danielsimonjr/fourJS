import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial, LitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebgpuRenderer, registerPickingPipeline } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Generates indirect arguments in a compute shader and checks the corresponding GPU color, shadow and ID draws. */
export async function probeIndirectDraws() {
  registerPickingPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 16;
  const r = new WebgpuRenderer();
  await r.initialize({ canvas });
  r.resize(32, 16);
  const target = new RenderTarget({ width: 32, height: 16 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const cmd = r.createComputeBuffer({ size: 24, indirect: true });
  const front = new UnlitMaterial({
      shadowSide: "double",
      color: [1, 0, 0, 1],
    }),
    back = new UnlitMaterial({ color: [0, 0, 1, 1] }),
    white = new LitMaterial();
  const wall = planeGeometry({ width: 2, height: 2 }),
    service = r.createPickingService();
  const results = [];
  try {
    for (const indexed of [false, true]) {
      const geometry = new BufferGeometry({
        positions: Float32Array.of(
          -0.9,
          -0.8,
          0,
          -0.1,
          -0.8,
          0,
          -0.5,
          0.8,
          0,
          0.1,
          -0.8,
          0,
          0.9,
          -0.8,
          0,
          0.5,
          0.8,
          0,
        ),
        indices: indexed ? Uint16Array.of(0, 1, 2, 0, 1, 2) : undefined,
      });
      const scene = new Scene(),
        triangles = new Mesh(geometry, front),
        receiver = new Mesh<LitMaterial | UnlitMaterial>(wall, back);
      receiver.position.z = -0.2;
      receiver.castShadow = false;
      scene.add(receiver, triangles);
      const dispatch = (count: number) =>
        r.compute({
          shader: `@group(0) @binding(0) var<storage, read_write> command:array<u32>;
        @compute @workgroup_size(1) fn computeMain(){
          command[1]=${count}u;command[2]=1u;command[3]=3u;command[4]=${indexed ? 3 : 0}u;command[5]=0u;
        }`,
          bindings: [cmd],
          workgroups: [1, 1, 1],
        });
      const sample = async () => {
        resolveWorldTransforms(scene);
        r.render(scene, [view], undefined, target);
        const pixels = new Uint8Array(await r.readPixels(target));
        return [8, 24].map((x) =>
          Array.from(pixels.slice(4 * (7 * 32 + x), 4 * (7 * 32 + x) + 3)),
        );
      };
      r.setIndirectDraw(geometry, cmd, 4);
      try {
        dispatch(3);
        const visible = await sample();
        service.update(scene, view);
        const picks = [];
        for (const x of [-0.5, 0.5])
          picks.push(
            (await service.pick({ viewport: view, ndcX: x, ndcY: 0 }))
              .nodeId === triangles.id,
          );
        dispatch(0);
        const empty = await sample();
        dispatch(3);
        front.colorWrite = front.depthWrite = false;
        receiver.material = white;
        const light = new DirectionalLight({
          castShadow: true,
          shadow: { extent: 2, mapSize: 64, far: 10 },
        });
        light.position.z = 2;
        scene.add(light);
        const shadow = await sample();
        front.colorWrite = front.depthWrite = true;
        receiver.material = back;
        scene.remove(light);
        r.setIndirectDraw(geometry, null);
        results.push({ visible, picks, empty, shadow, reset: await sample() });
      } finally {
        r.setIndirectDraw(geometry, null);
        geometry.dispose();
      }
    }
    return results;
  } finally {
    service.dispose();
    cmd.dispose();
    target.dispose();
    wall.dispose();
    front.dispose();
    back.dispose();
    white.dispose();
    r.dispose();
  }
}
