import { BufferGeometry, planeGeometry, ringGeometry } from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import type { CatmullRomTrajectory } from "fourJS/motion";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { Canvas2dRenderer } from "fourJS/render-canvas";
import { SvgRenderer } from "fourJS/render-svg";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransform,
  resolveWorldTransforms,
  type Node,
  type PerspectiveCamera,
} from "fourJS/scene";

/** Share a world-scale XZ chart between the transparent HUD and the SVG snapshot. */
export async function flightMap(
  canvas: HTMLCanvasElement,
  subject: "periapsis" | "skyreef",
) {
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -40,
    right: 40,
    top: 40,
    bottom: -40,
  });
  camera.position.z = 5;
  resolveWorldTransform(camera);
  const views = [
    {
      ...createFullscreenViewport(camera),
      clearColor: [0, 0, 0, 0] as [number, number, number, number],
    },
  ];
  const display = new Canvas2dRenderer();
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const vector = new SvgRenderer(svg);
  await Promise.all([display.initialize({ canvas }), vector.initialize()]);
  vector.resize(canvas.width, canvas.height);

  const grid = new UnlitMaterial({ color: [0.12, 0.44, 0.73, 0.26] });
  const teal = new UnlitMaterial({ color: [0.15, 0.9, 0.86, 0.57] });
  const ice = new UnlitMaterial({ color: [0.65, 1, 0.95, 1] });
  const orange = new UnlitMaterial({ color: [1, 0.29, 0.055, 1] });
  const wash = new UnlitMaterial({ color: [0.12, 0.54, 0.84, 0.19] });
  const materials = [grid, teal, ice, orange, wash];
  const geometries = new Set<BufferGeometry>();
  const axis = new Vector3(0, 0, 1);
  let order = 0;
  function plot(
    geometry: BufferGeometry,
    material: UnlitMaterial,
    x = 0,
    y = 0,
    angle = 0,
  ) {
    geometries.add(geometry);
    const node = new Renderable(geometry, material);
    node.renderOrder = order++;
    node.position.set(x, y, 0);
    node.rotation.setFromAxisAngle(axis, angle);
    scene.add(node);
    return node;
  }
  function ring(
    radius: number,
    width: number,
    material: UnlitMaterial,
    x = 0,
    y = 0,
  ) {
    plot(
      ringGeometry({
        innerRadius: radius - width,
        outerRadius: radius,
        thetaSegments: 96,
      }),
      material,
      x,
      y,
    );
  }

  // One range interval is ten world units. Shorten grid chords at the rim.
  for (let offset = -30; offset <= 30; offset += 10) {
    const line = planeGeometry({
      width: 2 * Math.sqrt(38 ** 2 - offset ** 2),
      height: 0.35,
    });
    plot(line, grid, 0, offset);
    plot(line, grid, offset, 0, Math.PI / 2);
  }
  for (const r of [10, 20, 30]) ring(r, 0.37, grid);
  ring(38, 0.45, teal);
  const tick = planeGeometry({ width: 1.25, height: 0.38 });
  const major = planeGeometry({ width: 2.6, height: 0.6 });
  for (let i = 0; i < 60; i++) {
    const angle = (i * Math.PI) / 30;
    const cardinal = i % 15 === 0;
    const radius = cardinal ? 36.1 : 36.85;
    plot(
      cardinal ? major : tick,
      cardinal ? ice : teal,
      radius * Math.cos(angle),
      radius * Math.sin(angle),
      angle,
    );
  }

  // Project negative world Z upward.
  if (subject === "skyreef") {
    const shape = new BufferGeometry({
      positions: new Float32Array([
        -15, 0, 0, -12, 3, 0, -5, 4, 0, 2, 3, 0, 9, 1.2, 0, 15, 0.57, 0, 19, 6,
        0, 17, 0, 0, 19, -6, 0, 15, -0.57, 0, 9, -1.2, 0, 2, -3, 0, -5, -4, 0,
        -12, -3, 0, 1, 12, 0, 1, -12, 0, 0, 0, 0,
      ]),
      indices: new Uint16Array([
        0, 13, 1, 1, 13, 2, 13, 12, 2, 2, 12, 3, 12, 11, 3, 3, 11, 4, 11, 10, 4,
        4, 10, 5, 10, 9, 5, 5, 9, 7, 5, 7, 6, 9, 8, 7, 2, 16, 14, 12, 15, 16,
      ]),
    });
    plot(shape, wash);
    ring(1.7, 0.43, teal, -3.2, 0);
  } else {
    ring(12, 12, wash, -18, 18);
    ring(12, 0.58, teal, -18, 18);
    ring(1.3, 1.3, ice, 5.7, 11);
    plot(planeGeometry({ width: 6.2, height: 0.91 }), ice);
    const end = planeGeometry({ width: 0.72, height: 2.3 });
    for (const x of [-2.74, 2.74]) plot(end, teal, x);
  }
  const pointer = plot(
    new BufferGeometry({
      positions: new Float32Array([
        3.3, 0, 0, -2.2, 2.1, 0, -1.15, 0, 0, -2.2, -2.1, 0,
      ]),
      indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
      mode: "triangles",
    }),
    orange,
  );
  const contacts: { craft: Node; marker: Renderable }[] = [];
  const direction = new Vector3();
  resolveWorldTransforms(scene);

  return {
    trace(course: CatmullRomTrajectory, duration: number) {
      const dot = ringGeometry({
        innerRadius: 0,
        outerRadius: 0.27,
        thetaSegments: 8,
      });
      const point = new Vector3();
      for (let i = 0; i < 40; i++) {
        course.samplePosition((i / 40) * duration, point);
        plot(dot, teal, point.x, -point.z);
      }
      pointer.renderOrder = order++;
    },
    track(ships: readonly Node[]) {
      const blip = planeGeometry({ width: 0.93, height: 0.93 });
      for (const craft of ships)
        contacts.push({ craft, marker: plot(blip, ice, 0, 0, Math.PI / 4) });
      pointer.renderOrder = order++;
    },
    draw(observer: PerspectiveCamera) {
      for (const contact of contacts) {
        const position = resolveWorldTransform(contact.craft).elements;
        contact.marker.position.set(position[12], -position[14], 0);
      }
      const world = resolveWorldTransform(observer).elements;
      const scale = Math.min(1, 35 / (Math.hypot(world[12], world[14]) || 1));
      pointer.position.set(scale * world[12], -scale * world[14], 0);
      observer.getWorldDirection(direction);
      pointer.rotation.setFromAxisAngle(
        axis,
        Math.atan2(-direction.z, direction.x),
      );
      resolveWorldTransforms(scene);
      display.render(scene, views);
    },
    exportSvg() {
      vector.render(scene, views);
      const source = new XMLSerializer().serializeToString(svg);
      const url = URL.createObjectURL(
        new Blob([source], { type: "image/svg+xml" }),
      );
      const link = document.createElement("a");
      link.download = subject + "-radar.svg";
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    dispose() {
      vector.dispose();
      display.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
