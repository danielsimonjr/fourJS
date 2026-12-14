/**
 * R-38 — §46 symbolic layers, end to end across `scene`, `render`, and
 * `render-webgl` (2026-08-08).
 *
 * The layer model is one fact spread over three packages: `@fourjs/scene` owns
 * the registry and the three masks (`Node.layers`, §47's `Camera.layers`, §48's
 * `Viewport.layerMask`), `@fourjs/render` filters during §64 traversal and
 * snapshots each node's mask onto its item, and `@fourjs/render-webgl` resolves
 * the per-view mask and skips what it does not want. No unit test inside any
 * one of them can check the agreement, which is what this file is for.
 *
 * Four claims:
 *
 * 1. **Declaring layers costs nothing.** A scene that exercises every shipped
 *    pipeline emits the byte-identical GL sequence whether or not its nodes,
 *    cameras, and viewports carry masks — as long as no view narrows. This is
 *    the **ninth run** of the recorded-sequence method (R-4, R-5, R-6, F13,
 *    A-1, R-13, R-15, and the R-6/R-13 re-runs), and it is the property the
 *    pixel goldens and the browser gate depend on. The four transcripts pinned
 *    in sibling files (`render-to-texture`, `render-effects`,
 *    `frame-statistics`, `standard-material`) were all recorded at commits
 *    before layers existed and are all still asserted verbatim; this file adds
 *    the A/B those cannot express, because a *pinned* transcript cannot show
 *    that two live scenes agree.
 * 2. **Filtering an item out is indistinguishable from it never having been
 *    there.** The GL a masked view emits for a scene containing a UI panel is
 *    identical to the GL the same view emits for a scene with no panel in it —
 *    which is the honest statement of "the filter removes draws and nothing
 *    else", stronger than counting `drawElements`.
 * 3. **One camera, two viewports, no overdraw.** The §118 flagship's recorded
 *    workaround (a screen-space panel parented to the camera because a second
 *    viewport would draw the whole scene twice) is discharged: each item is
 *    drawn exactly once across two views that select disjoint layers.
 * 4. **Traversal order and determinism are untouched.** A masked render list is
 *    a *subsequence* of the unmasked one, not a permutation of a subset, and
 *    two builds of the same masked scene agree exactly.
 *
 * The scenes are real and only the GL context is a double, for the reason
 * `render-graph.test.ts` gives at length.
 */

import { BufferGeometry, boxGeometry, planeGeometry } from "@fourjs/geometry";
import {
  LitMaterial,
  SpriteMaterial,
  StandardMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import {
  Mesh,
  Renderable,
  Sprite,
  Texture,
  buildRenderList,
  viewLayerMask,
  type RenderItem,
} from "@fourjs/render";
import { isFourError } from "@fourjs/core";
import { Vector2, Vector3 } from "@fourjs/math";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import {
  ALL_COLLISION_GROUPS,
  Collider,
  PhysicsWorld,
  RigidBody,
  type CollisionEvent,
} from "@fourjs/physics";
import {
  Rapier2dAdapter,
  Rapier3dAdapter,
  packInteractionGroups,
} from "@fourjs/physics-rapier";
import {
  ALL_LAYERS,
  DEFAULT_LAYER_MASK,
  DEFAULT_LAYER_NAME,
  DirectionalLight,
  Group,
  OrthographicCamera,
  QueryableScene,
  Scene,
  applyLayers,
  createFullscreenViewport,
  defineLayer,
  layerIndex,
  layerMask,
  layerMaskNames,
  layerNames,
  resetLayers,
  resolveWorldTransforms,
  type Viewport,
} from "@fourjs/scene";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  RecordingCanvas,
  createRecordingGl,
  type RecordingGl,
} from "./helpers/recording-gl.js";

// §59's standard surface is a registration seam on WebGL 2 since 2026-09-11
// (owner decision; the skinning shape): one explicit call links the program,
// and the renderer compiles it on the first `StandardMaterial` draw.
// Registered for the file, as an application registers once at setup.
registerStandardPipeline();

interface Harness {
  readonly recorder: RecordingGl;
  readonly renderer: WebglRenderer;
  readonly scene: Scene;
  readonly camera: OrthographicCamera;
  readonly views: Viewport[];
}

async function harness(): Promise<Harness> {
  const recorder = createRecordingGl();
  const renderer = new WebglRenderer();
  await renderer.initialize({ canvas: new RecordingCanvas(recorder.gl) });
  renderer.resize(256, 256);

  const scene = new Scene();
  scene.ambientLight[0] = 0.2;
  scene.ambientLight[1] = 0.2;
  scene.ambientLight[2] = 0.25;

  // §87 (R-8, 2026-08-09; tests typecheck gate, 2026-08-21): this said
  // `{ height: 6, aspect: 1 }` — two fields `OrthographicCameraOptions` does
  // not have, so the object was accepted and every property ignored, leaving
  // the default unit box `[-1, 1]²`. The box below is the 6 × 6 view the
  // harness always meant.
  const camera = new OrthographicCamera({
    left: -3,
    right: 3,
    bottom: -3,
    top: 3,
  });
  camera.transform.position.set(0, 0, 8);
  scene.add(camera);

  return {
    recorder,
    renderer,
    scene,
    camera,
    views: [createFullscreenViewport(camera)],
  };
}

/**
 * A transcript with GPU handles renamed to `kind#n` in first-seen order — the
 * aliasing `render-effects.test.ts` introduced, and the reason it gives: two
 * renderers mint different serials for the same frame, so the *relative* order
 * of a frame's own handles is what can be compared across runs.
 */
function aliasHandles(transcript: readonly string[]): string[] {
  const alias = new Map<string, string>();
  const counts = new Map<string, number>();
  return transcript.map((line) =>
    line.replace(/\{"kind":"[A-Za-z]+","serial":\d+\}/g, (handle) => {
      const existing = alias.get(handle);
      if (existing !== undefined) {
        return existing;
      }
      const kind = (JSON.parse(handle) as { kind: string }).kind;
      const index = counts.get(kind) ?? 0;
      counts.set(kind, index + 1);
      const name = `${kind}#${String(index)}`;
      alias.set(handle, name);
      return name;
    }),
  );
}

/** A 2×2 RGBA8 checker, the smallest texture that is not a solid colour. */
function checkerTexture(): Texture {
  const data = new Uint8Array(2 * 2 * 4);
  for (let i = 0; i < 4; i += 1) {
    const value = i % 2 === 0 ? 255 : 64;
    data[i * 4] = value;
    data[i * 4 + 1] = value;
    data[i * 4 + 2] = value;
    data[i * 4 + 3] = 255;
  }
  return new Texture({ width: 2, height: 2, data });
}

/** Positions, uvs and per-vertex colours — R-19's two unlit multipliers. */
function coloredQuad(): BufferGeometry {
  return new BufferGeometry({
    positions: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    colors: new Float32Array([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 0, 1]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
    mode: "triangles",
  });
}

/**
 * One draw through every pipeline this engine ships — flat unlit, unlit with a
 * texture and vertex colours, Lambert-lit, lit + texture, metallic-roughness,
 * and a blended sprite — under one directional light.
 *
 * Deliberately not a minimal scene: the property under test is that a filter
 * with a permissive mask changes nothing for *anybody*, and "anybody" is every
 * pipeline with its texture, vertex-colour, and blend-state switches, which a
 * one-quad scene would leave untested.
 */
function everyPipeline(test: Harness, texture: Texture): void {
  const light = new DirectionalLight({ color: [1, 0.95, 0.9], intensity: 2 });
  light.transform.position.set(0, 3, 3);
  test.scene.add(light);

  test.scene.add(
    new Renderable(planeGeometry(), new UnlitMaterial({ color: [1, 0, 0, 1] })),
  );
  test.scene.add(
    new Renderable(
      coloredQuad(),
      new UnlitMaterial({ map: texture, vertexColors: true }),
    ),
  );
  test.scene.add(
    new Renderable(
      boxGeometry(),
      new LitMaterial({ color: [0.8, 0.8, 0.85, 1] }),
    ),
  );
  test.scene.add(
    new Renderable(boxGeometry(), new LitMaterial({ map: texture })),
  );
  test.scene.add(
    new Renderable(
      boxGeometry(),
      new StandardMaterial({ metalness: 1, roughness: 0.25 }),
    ),
  );
  test.scene.add(new Sprite(new SpriteMaterial({ texture }), { width: 2 }));
}

/**
 * Warms every cache — programs, geometry buffers, textures, the lazy sampler
 * uploads — then records exactly one steady-state frame.
 */
function steadyFrame(test: Harness, views = test.views): string[] {
  resolveWorldTransforms(test.scene);
  test.renderer.render(test.scene, views);
  test.renderer.render(test.scene, views);

  test.recorder.reset();
  resolveWorldTransforms(test.scene);
  test.renderer.render(test.scene, views);
  return aliasHandles(test.recorder.transcript());
}

beforeEach(() => {
  resetLayers();
});

afterEach(() => {
  resetLayers();
});

describe("R-38 — declaring layers is byte-identical in GL (§46)", () => {
  it("emits the same frame whether or not the scene mentions layers", async () => {
    // A: the scene as it would have been written before §46 existed.
    const plain = await harness();
    everyPipeline(plain, checkerTexture());
    const before = steadyFrame(plain);

    // B: the same scene, every node placed on a named layer, the camera aimed
    // at all of them, and the viewport asking for all of them explicitly.
    const layered = await harness();
    everyPipeline(layered, checkerTexture());
    defineLayer("world");
    defineLayer("ui");
    applyLayers(layered.scene, layerMask("world", "ui"));
    layered.camera.layers = layerMask("world", "ui");
    const views = [
      {
        ...createFullscreenViewport(layered.camera),
        layerMask: layerMask("world", "ui"),
      },
    ];
    const after = steadyFrame(layered, views);

    expect(after).toEqual(before);
    // And the frame is not trivially empty: six draws went through it.
    expect(before.filter((line) => line.startsWith("draw"))).toHaveLength(6);
  });

  it("costs nothing when the camera and viewport keep their defaults", async () => {
    const plain = await harness();
    everyPipeline(plain, checkerTexture());
    const before = steadyFrame(plain);

    const layered = await harness();
    everyPipeline(layered, checkerTexture());
    applyLayers(layered.scene, layerMask("world"));
    // Nothing else touched: a default camera sees ALL_LAYERS and a fullscreen
    // viewport declares no mask, so the filter is a no-op on the existing path.
    layered.camera.layers = ALL_LAYERS;
    const after = steadyFrame(layered);

    expect(after).toEqual(before);
    expect(viewLayerMask(layered.views[0])).toBe(ALL_LAYERS);
  });
});

describe("R-38 — a filtered item draws exactly as an absent one (§48)", () => {
  /**
   * The same world content, with and without a UI panel that a
   * `layerMask("world")` view must not draw.
   */
  async function worldWithOptionalPanel(withPanel: boolean): Promise<Harness> {
    const test = await harness();
    const texture = checkerTexture();
    everyPipeline(test, texture);
    if (withPanel) {
      const panel = new Sprite(new SpriteMaterial({ texture }), { width: 1 });
      panel.layers = layerMask("ui");
      const label = new Renderable(
        planeGeometry(),
        new UnlitMaterial({ color: [0, 1, 0, 1] }),
      );
      label.layers = layerMask("ui");
      panel.add(label);
      test.scene.add(panel);
    }
    return test;
  }

  it("emits the GL of the panel-free scene when the view excludes the panel", async () => {
    defineLayer("world");
    defineLayer("ui");
    applyLayers(new Scene(), DEFAULT_LAYER_MASK); // keep bit order deterministic

    const absent = await worldWithOptionalPanel(false);
    const withoutPanel = steadyFrame(absent, [
      {
        ...createFullscreenViewport(absent.camera),
        layerMask: layerMask(DEFAULT_LAYER_NAME),
      },
    ]);

    const present = await worldWithOptionalPanel(true);
    const filtered = steadyFrame(present, [
      {
        ...createFullscreenViewport(present.camera),
        layerMask: layerMask(DEFAULT_LAYER_NAME),
      },
    ]);

    expect(filtered).toEqual(withoutPanel);
  });

  it("draws the panel — and only the panel — into the view that selects it", async () => {
    defineLayer("ui");
    const test = await worldWithOptionalPanel(true);
    const uiOnly = steadyFrame(test, [
      {
        ...createFullscreenViewport(test.camera, "ui"),
        layerMask: layerMask("ui"),
      },
    ]);

    // Two drawables on the `ui` layer, and nothing else in a scene of eight.
    expect(uiOnly.filter((line) => line.startsWith("draw"))).toHaveLength(2);
  });
});

describe("R-38 — one camera, two viewports, no overdraw (§48; the §118 follow-up)", () => {
  it("draws each item exactly once across two disjoint views", async () => {
    defineLayer("ui");
    const test = await harness();
    const texture = checkerTexture();
    everyPipeline(test, texture);

    const panel = new Sprite(new SpriteMaterial({ texture }), { width: 1 });
    panel.layers = layerMask("ui");
    test.scene.add(panel);

    const world: Viewport = {
      ...createFullscreenViewport(test.camera, "world"),
      layerMask: layerMask(DEFAULT_LAYER_NAME),
      clearColor: [0, 0, 0, 1],
    };
    const ui: Viewport = {
      ...createFullscreenViewport(test.camera, "ui"),
      layerMask: layerMask("ui"),
    };

    const transcript = steadyFrame(test, [world, ui]);
    const draws = transcript.filter((line) => line.startsWith("draw"));

    // Seven drawables, two views, seven draws — not fourteen. That is the
    // arithmetic the §118 flagship's camera-parented panel existed to avoid.
    expect(draws).toHaveLength(7);
    // Both views ran: two viewport rectangles, two depth clears.
    expect(transcript.filter((line) => line.startsWith("clearDepth"))).toEqual([
      "clearDepth(1)",
      "clearDepth(1)",
    ]);
  });

  it("resolves each view's mask from §48's fallback rule", async () => {
    defineLayer("ui");
    const test = await harness();
    test.camera.layers = layerMask(DEFAULT_LAYER_NAME, "ui");

    const inherits = createFullscreenViewport(test.camera, "inherits");
    const narrows: Viewport = {
      ...createFullscreenViewport(test.camera, "narrows"),
      layerMask: layerMask("ui"),
    };

    expect(viewLayerMask(inherits)).toBe(layerMask(DEFAULT_LAYER_NAME, "ui"));
    expect(viewLayerMask(narrows)).toBe(layerMask("ui"));
  });
});

describe("R-38 — determinism and ordering (§33, §64)", () => {
  it("makes a masked list a subsequence of the unmasked one", async () => {
    defineLayer("ui");
    const test = await harness();
    const texture = checkerTexture();
    everyPipeline(test, texture);
    // Put the third and fifth drawables on `ui`, so the survivors are not a
    // contiguous run and a permutation would be visible.
    const drawables = test.scene.children.filter(
      (node) => node instanceof Renderable,
    );
    drawables[2].layers = layerMask("ui");
    drawables[4].layers = layerMask("ui");
    resolveWorldTransforms(test.scene);

    const all: RenderItem[] = [];
    buildRenderList(test.scene, all);
    const allGeometries = all.map((item) => item.geometry);

    const masked: RenderItem[] = [];
    buildRenderList(test.scene, masked, layerMask(DEFAULT_LAYER_NAME));
    const maskedGeometries = masked.map((item) => item.geometry);

    expect(maskedGeometries).toHaveLength(allGeometries.length - 2);
    expect(
      allGeometries.filter((geometry) => maskedGeometries.includes(geometry)),
    ).toEqual(maskedGeometries);
  });

  it("builds the same masked list twice", async () => {
    defineLayer("ui");
    const test = await harness();
    everyPipeline(test, checkerTexture());
    test.scene.children[2].layers = layerMask("ui");
    resolveWorldTransforms(test.scene);

    const describeList = (mask: number): string[] => {
      const list: RenderItem[] = [];
      buildRenderList(test.scene, list, mask);
      return list.map(
        (item) =>
          `${item.kind}:${String(item.renderLayer)}:${String(item.renderOrder)}:` +
          `${String(item.transparent)}:${String(item.layers)}`,
      );
    };

    expect(describeList(layerMask(DEFAULT_LAYER_NAME))).toEqual(
      describeList(layerMask(DEFAULT_LAYER_NAME)),
    );
  });
});

describe("R-38 — §46's names survive the round trip a scene file needs", () => {
  it("restores a document's exact bit assignment by replaying its names", () => {
    defineLayer("ui");
    defineLayer("debug");
    const saved = layerNames();
    const savedNodeMask = layerMaskNames(layerMask("debug", "ui"));
    expect(saved).toEqual([DEFAULT_LAYER_NAME, "ui", "debug"]);
    expect(savedNodeMask).toEqual(["ui", "debug"]);

    // A reader in a fresh process — or after a reset — replays the names in
    // saved order and gets the same bits, which is why §46 requires the names
    // in the file and never the number.
    resetLayers();
    for (const name of saved) {
      defineLayer(name);
    }
    expect(layerNames()).toEqual(saved);

    let restored = 0;
    for (const name of savedNodeMask) {
      restored |= layerMask(name);
    }
    expect(layerMaskNames(restored >>> 0)).toEqual(savedNodeMask);
  });
});

/**
 * #1412a — §46's named layers reach §24's collision filtering, driven through a
 * real Rapier 2D solver (2026-12-04).
 *
 * The claims above are about §46's render side. These check the physics side by
 * stepping real `Group`s carrying `RigidBody` and `Collider` components, so a
 * bug that leaves the collider fields right and the solver wrong still fails.
 * The last two cases pin the limit the §46 registry does not have: Rapier packs
 * two 16-bit halves, so index 15 survives and index 16 is refused rather than
 * truncated.
 */

/** One fixed step (§10), the value the physics helpers use. */
const LAYER_STEP = 1 / 60;

/** The world every case in this block builds: gravity down, floor top at y = 0. */
async function openLayerWorld(): Promise<PhysicsWorld> {
  const world = new PhysicsWorld({
    dimension: "2d",
    adapter: new Rapier2dAdapter(),
  });
  await world.initialize();

  const floor = new Group();
  floor.name = "floor";
  floor.transform.position.set(0, -0.5, 0);
  // Explicit default-layer membership and an accept-every-layer filter, so a
  // ball narrowed to one named layer is blocked by *that* layer rather than by
  // a floor that happens to belong to all 32.
  floor.layers = layerMask(DEFAULT_LAYER_NAME);
  floor.addComponent(new RigidBody({ type: "static" }));
  floor.addComponent(
    new Collider({
      shape: { type: "rectangle", halfExtents: new Vector2(10, 0.5) },
      collisionGroups: layerMask(DEFAULT_LAYER_NAME),
      collisionMask: ALL_LAYERS,
    }),
  );
  world.addBody(floor);
  return world;
}

/**
 * A dynamic ball on `layer`, accepted by `accepts` — both §46 named layers, both
 * compiled through the registry so a case names layers and not bits.
 */
function dropLayerBall(
  world: PhysicsWorld,
  name: string,
  layer: string,
  accepts: readonly string[],
  x: number,
): { node: Group; collider: Collider } {
  const node = new Group();
  node.name = name;
  node.transform.position.set(x, 3, 0);
  node.transformAuthority = "physics";
  node.layers = layerMask(layer);
  node.addComponent(new RigidBody({ type: "dynamic" }));
  const collider = node.addComponent(
    new Collider({ shape: { type: "circle", radius: 0.3 } }),
  );
  collider.enableLayerFiltering(layerMask(...accepts));
  world.addBody(node);
  return { node, collider };
}

/** Every `collisionstart` naming `node`, counted over `steps` fixed steps. */
function countCollisions(
  world: PhysicsWorld,
  node: Group,
  steps: number,
): number {
  let starts = 0;
  const body = node.getComponent(RigidBody) as RigidBody;
  body.on("collisionstart", (event: CollisionEvent<RigidBody, Collider>) => {
    if (event.bodyA === body || event.bodyB === body) {
      starts += 1;
    }
  });
  for (let i = 0; i < steps; i += 1) {
    world.step(LAYER_STEP);
    world.dispatchEvents();
  }
  return starts;
}

describe("R-38/#1412a — named layers drive §24 collision filtering", () => {
  it("maps a named layer to a stable bit and derives the collider's fields", () => {
    const index = defineLayer("layer-collision-alpha");
    // The default layer holds index 0, so a freshly named layer is past it.
    expect(index).toBeGreaterThan(0);
    expect(layerMask("layer-collision-alpha")).toBe(1 << index);
    // The same name is the same bit on every call, forever.
    expect(layerMask("layer-collision-alpha")).toBe(1 << index);
    expect(layerIndex("layer-collision-alpha")).toBe(index);

    const node = new Group();
    node.layers = layerMask("layer-collision-alpha");
    node.addComponent(new RigidBody({ type: "dynamic" }));
    const collider = node.addComponent(
      new Collider({ shape: { type: "circle", radius: 0.2 } }),
    );
    collider.enableLayerFiltering(layerMask("layer-collision-alpha"));

    expect(collider.collisionGroups).toBe(layerMask("layer-collision-alpha"));
    expect(collider.collisionMask).toBe(layerMask("layer-collision-alpha"));
  });

  it("collides exactly once when a membership bit and a filter bit overlap", async () => {
    const world = await openLayerWorld();
    const ball = dropLayerBall(
      world,
      "overlapping",
      "layer-collision-alpha",
      ["layer-collision-alpha", DEFAULT_LAYER_NAME],
      0,
    );

    const starts = countCollisions(world, ball.node, 90);

    // On the floor, not through it: one contact opened and never re-opened.
    expect(starts).toBe(1);
    expect(ball.node.transform.position.y).toBeGreaterThan(0.25);
    expect(ball.node.transform.position.y).toBeLessThan(0.35);
    // Membership survived registration as the *named* layer's bit, so the
    // collision above happened on the derived values and not on a default.
    expect(ball.collider.collisionGroups).toBe(
      layerMask("layer-collision-alpha"),
    );
    expect(ball.collider.collisionGroups).not.toBe(ALL_COLLISION_GROUPS);
    // The control that makes the case above mean something: the same ball
    // accepts the floor's bit, so a second world with an identical ball that
    // does not accept it falls through. Both ran the same solver, so the
    // difference is the filter and nothing else.
    const control = await openLayerWorld();
    const unaccepted = dropLayerBall(
      control,
      "unaccepted",
      "layer-collision-alpha",
      ["layer-collision-beta"],
      0,
    );
    expect(countCollisions(control, unaccepted.node, 90)).toBe(0);
    expect(unaccepted.node.transform.position.y).toBeLessThan(0);
  });

  it("does not collide when the two bodies are on disjoint bits", async () => {
    const world = await openLayerWorld();
    defineLayer("layer-collision-alpha");
    defineLayer("layer-collision-beta");
    const ball = dropLayerBall(
      world,
      "disjoint",
      "layer-collision-beta",
      // Accepts only its own layer; the floor is on the default layer, so the
      // mutual rule fails on the ball's side.
      ["layer-collision-beta"],
      1,
    );

    const starts = countCollisions(world, ball.node, 120);

    expect(starts).toBe(0);
    // It kept falling through the floor instead of resting on it: the filter
    // removed the pair, it did not merely stop reporting it.
    expect(ball.node.transform.position.y).toBeLessThan(-2);
    expect(ball.collider.collisionGroups).toBe(
      layerMask("layer-collision-beta"),
    );
  });

  it("keeps two bodies on the same layer colliding when nothing else shares the bit", async () => {
    const world = await openLayerWorld();
    defineLayer("layer-collision-alpha");
    defineLayer("layer-collision-beta");
    // Both on alpha and mutually accepting alpha, launched at each other from
    // 3 units apart. The floor is on the default layer, so neither ball ever
    // reaches it — the only pair that can open a contact is the two alpha
    // bodies, which meet in mid-air after about three quarters of a second.
    const left = dropLayerBall(
      world,
      "left",
      "layer-collision-alpha",
      ["layer-collision-alpha"],
      -1.5,
    );
    const right = dropLayerBall(
      world,
      "right",
      "layer-collision-alpha",
      ["layer-collision-alpha"],
      1.5,
    );

    let leftStarts = 0;
    let rightStarts = 0;
    const leftBody = left.node.getComponent(RigidBody) as RigidBody;
    const rightBody = right.node.getComponent(RigidBody) as RigidBody;
    leftBody.on("collisionstart", () => (leftStarts += 1));
    rightBody.on("collisionstart", () => (rightStarts += 1));

    expect(world.setLinearVelocity(left.node, new Vector3(2, 0, 0))).toBe(true);
    expect(world.setLinearVelocity(right.node, new Vector3(-2, 0, 0))).toBe(
      true,
    );
    for (let i = 0; i < 60; i += 1) {
      world.step(LAYER_STEP);
      world.dispatchEvents();
    }

    // Exactly one pair opened, reported once on each body's emitter — not zero
    // (same layer must collide) and not two (one pair is one event per side).
    expect(leftStarts).toBe(1);
    expect(rightStarts).toBe(1);
    // They met, pushed apart, and are no longer closing: the contact is a real
    // solve, not a reported overlap. Both are still airborne, so nothing here
    // is a floor contact that slipped through the filter.
    expect(left.node.transform.position.x).toBeLessThan(0);
    expect(right.node.transform.position.x).toBeGreaterThan(0);
    expect(Math.abs(left.node.transform.position.x)).toBeLessThan(1.5);
    expect(Math.abs(right.node.transform.position.x)).toBeLessThan(1.5);
    expect(left.node.transform.position.y).toBeLessThan(1);
    expect(right.node.transform.position.y).toBeLessThan(1);
    expect(left.collider.collisionGroups).toBe(
      layerMask("layer-collision-alpha"),
    );
    expect(right.collider.collisionGroups).toBe(
      layerMask("layer-collision-alpha"),
    );
  });

  it("round-trips layer index 15 through the 16-bit interaction packing", () => {
    // Index 15's bit value, computed from the registry rather than hard-coded.
    while (layerNames().length < 15) {
      defineLayer(`layer-filler-${String(layerNames().length)}`);
    }
    const index = defineLayer("layer-collision-high");
    expect(index).toBe(15);
    const bit = layerMask("layer-collision-high");
    expect(bit).toBe(32768);

    const packed = packInteractionGroups(bit, bit);
    // Membership in the high half, filter in the low half, nothing truncated.
    expect(packed).toBe(0x80008000);
    expect(packed >>> 16).toBe(32768);
    expect(packed & 0xffff).toBe(32768);
  });

  it("refuses layer index 16 with the packer's message instead of truncating", () => {
    while (layerNames().length < 15) {
      defineLayer(`layer-filler-${String(layerNames().length)}`);
    }
    // The highest index a Rapier half can carry, defined beside the one that
    // cannot, so the two bits are compared on the same registry state.
    expect(defineLayer("layer-collision-high")).toBe(15);
    const index = defineLayer("layer-collision-overflow");
    expect(index).toBe(16);
    const bit = layerMask("layer-collision-overflow");
    expect(bit).toBe(65536);

    let caught: unknown;
    try {
      packInteractionGroups(bit, bit);
    } catch (error) {
      caught = error;
    }
    // The exact class, the code, and the message — dropping the high bit and
    // returning 0 would make a body on layer 16 collide with nothing at all.
    expect(isFourError(caught)).toBe(true);
    const error = caught as Error & { code: string; name: string };
    expect(error.name).toBe("FourError");
    expect(error.code).toBe("INVALID_APPLICATION_STATE");
    expect(error.message).toContain(
      "collisionGroups must be an integer in [0, 65535]",
    );
    expect(error.message).toContain("got 65536");
    expect(error.message).toContain("16 bits each");
    // And the layer above is still a real, distinct engine bit.
    expect(layerMask("layer-collision-high")).toBe(32768);
    expect(layerMask("layer-collision-overflow")).not.toBe(
      layerMask("layer-collision-high"),
    );
  });
});

// ---------------------------------------------------------------------------
// #1412a challenger pass (2026-12-04): cases the builder's own suite left
// unproven. Each one is load-bearing against a specific way the feature could
// be wrong and still pass the suite above.
// ---------------------------------------------------------------------------

describe("R-38/#1412a — §24's filter rule is mutual, on a real solver", () => {
  /**
   * The layer world, but the floor keeps an **authored** mask that accepts
   * only the default layer, with filtering off. Rapier's contact rule needs
   * *both* halves — `(a.groups & b.mask) !== 0 && (b.groups & a.mask) !== 0` —
   * so this floor rejects every ball whose membership bit it does not name,
   * no matter what the ball's own filter says.
   */
  async function openRejectingFloorWorld(): Promise<PhysicsWorld> {
    const world = new PhysicsWorld({
      dimension: "2d",
      adapter: new Rapier2dAdapter(),
    });
    await world.initialize();

    const floor = new Group();
    floor.transform.position.set(0, -0.5, 0);
    floor.layers = layerMask(DEFAULT_LAYER_NAME);
    floor.addComponent(new RigidBody({ type: "static" }));
    floor.addComponent(
      new Collider({
        shape: { type: "rectangle", halfExtents: new Vector2(10, 0.5) },
        collisionGroups: layerMask(DEFAULT_LAYER_NAME),
        collisionMask: layerMask(DEFAULT_LAYER_NAME),
      }),
    );
    world.addBody(floor);
    return world;
  }

  it("keeps the bodies apart when only one side accepts (A accepts B, B rejects A)", async () => {
    const world = await openRejectingFloorWorld();
    // The ball accepts the floor's layer AND its own, so the ball's half of
    // the rule passes; the floor's authored mask rejects the ball's layer, so
    // the floor's half fails. The pair must be removed — a filter that only
    // consulted the accepting side would catch the ball here.
    const ball = dropLayerBall(
      world,
      "one-way",
      "layer-collision-alpha",
      ["layer-collision-alpha", DEFAULT_LAYER_NAME],
      0,
    );

    expect(countCollisions(world, ball.node, 120)).toBe(0);
    expect(ball.node.transform.position.y).toBeLessThan(-2);
    // The ball's own derived pair is still the documented one: its membership
    // and its authored filter, untouched by the other side's rejection.
    expect(ball.collider.collisionGroups).toBe(
      layerMask("layer-collision-alpha"),
    );
    expect(ball.collider.collisionMask).toBe(
      layerMask("layer-collision-alpha", DEFAULT_LAYER_NAME),
    );
  });

  it("collides with nothing at all when the filter is the empty mask", async () => {
    const world = await openLayerWorld();
    // `layerMask()` of no names is `0`: the collider is parked out of every
    // interaction, including its own layer and the floor's.
    const ball = dropLayerBall(world, "parked", "layer-collision-alpha", [], 0);

    expect(ball.collider.collisionMask).toBe(0);
    expect(countCollisions(world, ball.node, 120)).toBe(0);
    expect(ball.node.transform.position.y).toBeLessThan(-2);
  });
});

describe("R-38/#1412a — named layers drive §24 filtering in 3D too", () => {
  /**
   * The 3D twin of `openLayerWorld`: a box floor whose top face is at y = 0,
   * on the default layer, accepting every layer.
   */
  async function open3dLayerWorld(): Promise<PhysicsWorld> {
    const world = new PhysicsWorld({
      dimension: "3d",
      adapter: new Rapier3dAdapter(),
    });
    await world.initialize();

    const floor = new Group();
    floor.transform.position.set(0, -0.5, 0);
    floor.layers = layerMask(DEFAULT_LAYER_NAME);
    floor.addComponent(new RigidBody({ type: "static" }));
    floor.addComponent(
      new Collider({
        shape: { type: "box", halfExtents: new Vector3(10, 0.5, 10) },
        collisionGroups: layerMask(DEFAULT_LAYER_NAME),
        collisionMask: ALL_LAYERS,
      }),
    );
    world.addBody(floor);
    return world;
  }

  /** `dropLayerBall`'s 3D twin: a sphere instead of a circle. */
  function drop3dLayerBall(
    world: PhysicsWorld,
    name: string,
    layer: string,
    accepts: readonly string[],
    x: number,
  ): { node: Group; collider: Collider } {
    const node = new Group();
    node.name = name;
    node.transform.position.set(x, 3, 0);
    node.transformAuthority = "physics";
    node.layers = layerMask(layer);
    node.addComponent(new RigidBody({ type: "dynamic" }));
    const collider = node.addComponent(
      new Collider({ shape: { type: "sphere", radius: 0.3 } }),
    );
    collider.enableLayerFiltering(layerMask(...accepts));
    world.addBody(node);
    return { node, collider };
  }

  it("collides exactly once when the membership and filter bits overlap (3D)", async () => {
    const world = await open3dLayerWorld();
    const ball = drop3dLayerBall(
      world,
      "overlapping-3d",
      "layer-collision-alpha",
      ["layer-collision-alpha", DEFAULT_LAYER_NAME],
      0,
    );

    expect(countCollisions(world, ball.node, 90)).toBe(1);
    // Resting on the floor, not through it — the derived pair reached the
    // Rapier 3D packer, not just the 2D one.
    expect(ball.node.transform.position.y).toBeGreaterThan(0.25);
    expect(ball.node.transform.position.y).toBeLessThan(0.35);
    expect(ball.collider.collisionGroups).toBe(
      layerMask("layer-collision-alpha"),
    );
  });

  it("falls through on disjoint bits (3D)", async () => {
    const world = await open3dLayerWorld();
    const ball = drop3dLayerBall(
      world,
      "disjoint-3d",
      "layer-collision-beta",
      ["layer-collision-beta"],
      0,
    );

    expect(countCollisions(world, ball.node, 120)).toBe(0);
    expect(ball.node.transform.position.y).toBeLessThan(-2);
    expect(ball.collider.collisionGroups).toBe(
      layerMask("layer-collision-beta"),
    );
  });
});

describe("R-38/#1412a — a body on layer 16 is refused at registration", () => {
  it("throws the packer's refusal through world.addBody, and the world stays usable", async () => {
    const world = await openLayerWorld();
    // `alpha` first, so it takes a low index the Rapier half can carry; the
    // fillers then push the registry to index 15, and the next name lands at
    // index 16 — the first bit Rapier's 16-bit membership half cannot carry.
    defineLayer("layer-collision-alpha");
    while (layerNames().length < 16) {
      defineLayer(`layer-filler-${String(layerNames().length)}`);
    }
    expect(defineLayer("layer-collision-overflow")).toBe(16);

    const node = new Group();
    node.layers = layerMask("layer-collision-overflow");
    node.addComponent(new RigidBody({ type: "dynamic" }));
    const collider = node.addComponent(
      new Collider({ shape: { type: "circle", radius: 0.3 } }),
    );
    // Accept every layer: the refusal must come from the *membership* half.
    collider.enableLayerFiltering();

    let caught: unknown;
    try {
      world.addBody(node);
    } catch (error) {
      caught = error;
    }
    // §46's registry accepts the mask (32 bits), so the refusal surfaces at
    // the solver boundary, as the §24 conversion the value cannot survive.
    expect(isFourError(caught)).toBe(true);
    const error = caught as Error & { code: string };
    expect(error.code).toBe("INVALID_APPLICATION_STATE");
    expect(error.message).toContain(
      "collisionGroups must be an integer in [0, 65535]",
    );
    expect(error.message).toContain("got 65536");

    // The refusal left the world usable: the floor was registered before the
    // throw, and a later ball on a representable layer still lands on it.
    const ball = dropLayerBall(
      world,
      "after",
      "layer-collision-alpha",
      ["layer-collision-alpha", DEFAULT_LAYER_NAME],
      0,
    );
    expect(countCollisions(world, ball.node, 90)).toBe(1);
    expect(ball.node.transform.position.y).toBeGreaterThan(0.25);
  });
});

it("orders debug and editor overlays by registered ordinal and filters each independently", () => {
  const scene = new Scene();
  const debug = new Renderable(planeGeometry(), new UnlitMaterial());
  const editor = new Renderable(planeGeometry(), new UnlitMaterial());
  debug.renderLayer = defineLayer("debug");
  editor.renderLayer = defineLayer("editor");
  editor.layers = layerMask("editor");
  debug.layers = layerMask("debug");
  scene.add(editor, debug);
  resolveWorldTransforms(scene);
  const draw = (mask: number) =>
    buildRenderList(scene, [], mask).map((item) => item.geometry.id);
  expect(draw(ALL_LAYERS)).toEqual([debug.geometry.id, editor.geometry.id]);
  expect(draw(DEFAULT_LAYER_MASK)).toEqual([]);
  expect(draw(layerMask("debug"))).toEqual([debug.geometry.id]);
  expect(draw(layerMask("editor"))).toEqual([editor.geometry.id]);
});

it("resolves the §46 mesh selector independently of view layer membership", () => {
  const scene = new QueryableScene();
  scene.queryTypes.set("Mesh", Mesh);
  const mesh = new Mesh(planeGeometry(), new UnlitMaterial());
  mesh.tags.add("dynamic");
  mesh.layers = 0;
  scene.add(mesh);
  expect(scene.query("Mesh.dynamic[visible=true]")).toBe(mesh);
  mesh.visible = false;
  expect(scene.query("Mesh.dynamic[visible=true]")).toBeNull();
});
