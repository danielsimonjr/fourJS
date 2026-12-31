import { expect, test, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readModelArchive } from "fourJS/assets";

const site = "http://localhost:4211/";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const ready = async (page: Page) =>
  expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
async function menu(page: Page, group: string, label: string) {
  await button(page, group).click();
  await page.getByRole("menuitem", { name: label, exact: true }).click();
}
async function number(page: Page, label: string, value: string) {
  const field = page.getByLabel(label, { exact: true });
  await field.fill(value);
  await field.press("Enter");
}
async function download(page: Page, label: string) {
  const pending = page.waitForEvent("download");
  await menu(page, "Export", label);
  return readFile(await (await pending).path());
}
async function serveWebsite(
  page: Page,
  zip: ReturnType<typeof readModelArchive>,
) {
  const prefix = site + "nested/site/";
  const missing: string[] = [];
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    const name = url.startsWith(prefix)
      ? url.slice(prefix.length) || "index.html"
      : "";
    if (!zip.names.includes(name)) {
      missing.push(url);
      await route.abort();
      return;
    }
    const ext = name.split(".").at(-1)!;
    const mime: Record<string, string> = {
      html: "text/html",
      js: "text/javascript",
      css: "text/css",
      json: "application/json",
      svg: "image/svg+xml",
      wasm: "application/wasm",
    };
    await route.fulfill({
      contentType: mime[ext] ?? "application/octet-stream",
      body: Buffer.from(await zip.read(name)),
    });
  });
  await page.goto(prefix);
  return missing;
}
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1320, height: 800 });
  await page.goto(site);
  await ready(page);
  await menu(page, "File", "New scene");
});

test("edits geometry, groups subtrees, binds a camera, and restores history", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await menu(page, "Add", "Box");
  await number(page, "Width", "2");
  await button(page, "Convert to mesh").click();
  await expect(button(page, "Compute vertex normals")).toBeVisible();
  await menu(page, "Add", "Sphere");
  await button(page, "Box").click({ modifiers: ["Control"] });
  await page.keyboard.press("Control+g");
  await expect(button(page, "Group")).toBeVisible();
  await page.keyboard.press("Control+d");
  await expect(button(page, "Group copy")).toBeVisible();
  await expect(button(page, "Sphere copy")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(button(page, "Sphere copy")).toHaveCount(0);
  await menu(page, "Add", "Perspective Camera");
  await button(page, "Look through camera").click();
  await expect(page.locator("#camera")).toContainText("Perspective Camera");
  await button(page, "Return to editor camera").click();
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Keep history").check();
  await page.reload();
  await ready(page);
  await expect(button(page, "Undo")).toBeEnabled();
  await button(page, "Undo").click();
  await expect(page.locator("#camera")).toContainText("Perspective Camera");
  await button(page, "Redo").click();
  await expect(page.locator("#camera")).not.toContainText("Perspective Camera");
  const savedHistory = () =>
    page.evaluate(() => localStorage.getItem("fourJS.scene-editor.v1.history"));
  expect(await savedHistory()).not.toBeNull();
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Autosave").uncheck();
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Clear history").click();
  await expect(button(page, "Undo")).toBeDisabled();
  expect(await savedHistory()).toBeNull();
  expect(errors).toEqual([]);
});

test("scrubs a motion track without persisting the preview pose", async ({
  page,
}) => {
  await menu(page, "Add", "Box");
  await menu(page, "Add", "Sphere");
  await number(page, "Position X", "0");
  await button(page, "Add keyframe").click();
  await number(page, "Time in seconds", "2");
  await number(page, "Position X", "4");
  await button(page, "Add keyframe").click();
  await number(page, "Time in seconds", "1");
  await expect(page.getByLabel("Position X", { exact: true })).toHaveValue(
    "2.000",
  );
  await menu(page, "Render", "Image…");
  const render = page.getByRole("dialog", { name: "Render image" });
  await render.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Time in seconds")).toHaveValue("1.000");
  await expect(page.getByLabel("Position X", { exact: true })).toHaveValue(
    "2.000",
  );
  await button(page, "Box").click();
  await button(page, "Sphere").click();
  await expect(page.getByLabel("Position X", { exact: true })).toHaveValue(
    "2.000",
  );
  await button(page, "Stop").click();
  await expect(page.getByLabel("Position X", { exact: true })).toHaveValue(
    "4.000",
  );
  await button(page, "Next keyframe").click();
  await expect(page.getByLabel("Time in seconds")).toHaveValue("2.000");
  await button(page, "Remove keyframe").click();
  await expect(button(page, "Remove keyframe")).toBeDisabled();
  await button(page, "Undo").click();
  await expect(button(page, "Remove keyframe")).toBeEnabled();
});

test("edits cubic transform slopes, previews the path and reopens a glTF with its handles", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await menu(page, "Add", "Box");
  await button(page, "Add keyframe").click();
  await number(page, "Time in seconds", "2");
  await button(page, "Add keyframe").click();
  await button(page, "Previous keyframe").click();
  await button(page, "Transform curves").click();
  const field = (name: string) =>
    page.locator("#properties").getByLabel(name, { exact: true });
  await field("Position interpolation").selectOption("cubic");
  await field("Scale interpolation").selectOption("cubic");
  await number(page, "Scale outgoing slope X", "-7");
  await expect(page.locator("#toast")).toContainText("allowed scale range");
  await expect(field("Scale outgoing slope X")).toHaveValue("0");
  await number(page, "Position outgoing slope X", "4");
  await button(page, "Next keyframe").click();
  await number(page, "Position incoming slope X", "-4");
  await button(page, "Undo").click();
  await expect(field("Position incoming slope X")).toHaveValue("0");
  await button(page, "Redo").click();
  await expect(field("Position incoming slope X")).toHaveValue("-4");
  await button(page, "Animation tracks").click();
  await button(page, "Motion path").click();
  await expect(button(page, "Motion path")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await number(page, "Time in seconds", "1");
  await expect(field("Position X")).toHaveValue("2.000");
  const file = await download(page, "GLTF");
  const gltf = JSON.parse(file.toString());
  expect(
    gltf.animations[0].samplers.filter(
      (s: { interpolation: string }) => s.interpolation === "CUBICSPLINE",
    ),
  ).toHaveLength(2);
  await menu(page, "File", "New scene");
  await page.locator("#models").setInputFiles({
    name: "Bend.gltf",
    mimeType: "model/gltf+json",
    buffer: file,
  });
  await expect(page.locator("#stats")).not.toContainText("Objects 0");
  const saved = JSON.parse(
    (await download(page, "Project (.json)")).toString(),
  );
  const box = saved.items.find(
    (item: { keyframes?: unknown[] }) => item.keyframes?.length,
  );
  expect(box.keyframes).toHaveLength(2);
  expect(box.keyframes[0].tangents.position.out).toEqual([4, 0, 0]);
  expect(box.keyframes[1].tangents.position.in).toEqual([-4, 0, 0]);
  await button(page, box.name).click();
  await number(page, "Time in seconds", "0");
  await expect(field("Position outgoing slope X")).toHaveValue("4");
  await number(page, "Position outgoing slope X", "8");
  await number(page, "Time in seconds", "1");
  await expect(field("Position X")).toHaveValue("3.000");
  expect(errors).toEqual([]);
});

test("imports a model folder with repeated file names as one undoable edit", async ({
  page,
}, info) => {
  const folder = info.outputPath("model-kit");
  const images = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 2;
    const ctx = canvas.getContext("2d")!;
    return ["red", "green"].map((color) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 2, 2);
      return canvas.toDataURL("image/png");
    });
  });
  for (const [i, name] of ["Ruby", "Leaf"].entries()) {
    const directory = join(folder, name);
    await mkdir(join(directory, "library"), { recursive: true });
    await mkdir(join(directory, "maps"));
    await writeFile(
      join(directory, "shape.obj"),
      "mtllib library/shape.mtl\no " +
        name +
        "\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl paint\nf 1 2 3\n",
    );
    await writeFile(
      join(directory, "library", "shape.mtl"),
      "newmtl paint\nKd 1 1 1\nmap_Kd ../maps/tile.png\n",
    );
    await writeFile(
      join(directory, "maps", "tile.png"),
      Buffer.from(images[i].split(",")[1], "base64"),
    );
  }
  const choose = async () => {
    const pending = page.waitForEvent("filechooser");
    await menu(page, "File", "Import model folder…");
    await (await pending).setFiles(folder);
  };
  await choose();
  await expect(button(page, "Ruby")).toBeVisible();
  await expect(button(page, "Leaf")).toBeVisible();
  const scene = JSON.parse(
    (await download(page, "Project (.json)")).toString(),
  );
  expect(scene.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "Ruby", texture: images[0] }),
      expect.objectContaining({ name: "Leaf", texture: images[1] }),
    ]),
  );
  expect(JSON.stringify(scene)).not.toContain("model-kit");
  await button(page, "Undo").click();
  await expect(page.locator("#stats")).toContainText("Objects 0");
  await button(page, "Redo").click();
  await expect(button(page, "Leaf")).toBeVisible();

  // A broken relative path must not fall back to the other asset's texture.
  await writeFile(
    join(folder, "Ruby", "library", "shape.mtl"),
    "newmtl paint\nmap_Kd ../missing/tile.png\n",
  );
  await choose();
  await expect(page.locator("#toast")).toContainText("missing companion");
  expect(
    JSON.parse((await download(page, "Project (.json)")).toString()),
  ).toEqual(scene);
});

test("round trips a local Draco mesh and runs the editable web export below a nested path", async ({
  page,
}) => {
  await menu(page, "Add", "Box");
  const buffer = await download(page, "DRC (selected mesh)");
  expect(buffer.toString("ascii", 0, 5)).toBe("DRACO");
  await page.locator("#models").setInputFiles({
    name: "shape.drc",
    mimeType: "application/octet-stream",
    buffer,
  });
  await expect(page.locator("#stats")).toContainText("Objects 2", {
    timeout: 20000,
  });
  await page.getByRole("tab", { name: "Project" }).click();
  await page.getByLabel("Include editor").check();
  const zip = readModelArchive(
    new Uint8Array(await download(page, "Website (.zip)")),
  );
  expect(zip.names).toEqual(
    expect.arrayContaining([
      "index.html",
      "scene.json",
      "edit.html",
      "draco-LICENSE.txt",
    ]),
  );
  expect(zip.names).toContain("editor-manifest.json");
  for (const file of [
    "manifest.webmanifest",
    "install.js",
    "sw.js",
    "apple-touch-icon.png",
    "icon-192.png",
    "icon-512.png",
    "icon-maskable.png",
  ])
    expect(zip.names).not.toContain(file);
  const editable = new TextDecoder().decode(await zip.read("edit.html"));
  expect(editable).not.toMatch(
    /manifest\.webmanifest|install\.js|apple-touch-icon/,
  );
  const missing = await serveWebsite(page, zip);
  await expect(page.getByRole("status")).toHaveText("Untitled", {
    timeout: 30000,
  });
  await button(page, "Play").click();
  await expect(button(page, "Stop")).toBeVisible();
  const savedProject = () =>
    page.evaluate(() => localStorage.getItem("fourJS.scene-editor.v1"));
  const original = await savedProject();
  await page.getByRole("link", { name: "Open editor" }).click();
  await ready(page);
  await expect(page.locator("#stats")).toContainText("Objects 2");
  await expect(page.locator("#status")).toHaveText("File only");
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByLabel("Autosave")).toHaveCount(0);
  await expect(page.getByLabel("Keep history")).toHaveCount(0);
  await menu(page, "Add", "Sphere");
  await expect(page.locator("#stats")).toContainText("Objects 3");
  expect(await savedProject()).toBe(original);
  expect(missing).toEqual([]);
});

test("round trips editor resources and renders a sampled still through the scene camera", async ({
  page,
}) => {
  await menu(page, "Add", "Sphere");
  const geometry = page.waitForEvent("download");
  await button(page, "Export geometry").click();
  const data = await readFile(await (await geometry).path());
  await page.locator("#models").setInputFiles({
    name: "ball.geometry.json",
    mimeType: "application/json",
    buffer: data,
  });
  await expect(page.locator("#stats")).toContainText("Objects 2");
  const material = {
    format: "fourJS.material",
    version: 1,
    material: "standard",
    roughness: 0.5,
    metalness: 0.7,
    color: "#216dac",
  };
  await page.locator("#models").setInputFiles({
    name: "blue.material.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(material)),
  });
  await expect(page.getByLabel("Material color", { exact: true })).toHaveValue(
    "#216dac",
  );
  await button(page, "Undo").click();
  await expect(
    page.getByLabel("Material color", { exact: true }),
  ).not.toHaveValue("#216dac");
  await menu(page, "Render", "Image…");
  const dialog = page.getByRole("dialog", { name: "Render image" });
  await dialog.getByLabel("Shading").selectOption("trace");
  await dialog.getByLabel("Width").fill("96");
  await dialog.getByLabel("Height").fill("72");
  await dialog.getByLabel("Samples").fill("2");
  const output = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Render", exact: true }).click();
  const png = await readFile(await (await output).path());
  expect(png.toString("ascii", 1, 4)).toBe("PNG");
  expect(png.readUInt32BE(16)).toBe(96);
  expect(png.readUInt32BE(20)).toBe(72);
  expect(png.length).toBeGreaterThan(500);
  await expect(dialog).toHaveCount(0);
});

test("edits named clips and morph keys, scrubs tracks and exports the rest pose", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const frame = (time: number, x: number, weight: number) => ({
    time,
    position: [x, 1, 0],
    rotation: [time * 20, time * 30, 0],
    scale: [1 + time / 8, 1 + time, 1],
    interpolation: { rotation: "spherical", scale: [0] },
    weights: [weight],
  });
  const project = {
    format: "fourJS.scene-editor",
    version: 2,
    name: "Test clips",
    items: [
      {
        id: "sail",
        kind: "Mesh",
        name: "Sail",
        visible: true,
        position: [0, 1, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        color: "#8030ee",
        roughness: 0.5,
        metalness: 0,
        mesh: {
          positions: [-1, -1, 0, 1, -1, 0, 0, 1, 0],
          morphs: [
            {
              name: "Bend",
              weight: 0.25,
              positions: [-1, -1, 0, 1, -1, 0, 0, 2, 0],
            },
          ],
        },
        keyframes: [frame(0, -2, 0), frame(2, 2, 1)],
      },
    ],
  };
  await page.locator("#file").setInputFiles({
    name: "Sail.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const weight = page.getByLabel("Morph 1 weight", { exact: true });
  await expect(weight).toHaveValue("0.25");
  const clock = page.getByLabel("Time in seconds");
  await number(page, "Time in seconds", "1");
  await expect(weight).toHaveValue("0.5");
  await number(page, "Morph 1 weight", "0.75");
  await button(page, "Add keyframe").click();
  await button(page, "Animation tracks").click();
  const tracks = page.locator("#tracks");
  await expect(tracks.locator(".track-row")).toHaveCount(4);
  const scale = tracks.getByRole("button", { name: "Scale" }).locator("path");
  await expect(scale.nth(0)).toHaveAttribute("d", /H[0-9.]+V/);
  await expect(scale.nth(1)).toHaveAttribute("d", /^M[^HV]+L[^HV]+$/);
  await expect(
    tracks
      .getByRole("button", { name: "Rotation (°)" })
      .locator("path")
      .first(),
  ).toHaveAttribute("d", /(?:L[^L]+){10}/);
  await button(page, "Motion path").click();
  await expect(button(page, "Motion path")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await tracks.getByRole("button", { name: "Bend" }).press("ArrowLeft");
  await expect(clock).toHaveValue("0.000");
  await expect(weight).toHaveValue("0");
  await button(page, "Stop").click();
  await expect(weight).toHaveValue("0.75");
  await page.getByRole("tab", { name: "Project" }).click();
  const clip = page.getByLabel("Clip", { exact: true });
  const name = page.getByLabel("Clip name");
  await name.fill("Raise");
  await page.getByLabel("End (s)", { exact: true }).fill("1");
  await button(page, "Add clip").click();
  await expect(clip).toHaveValue("Raise");
  await name.fill("Lower");
  await page.getByLabel("End (s)", { exact: true }).fill("2");
  await page.getByLabel("Start (s)", { exact: true }).fill("1");
  await button(page, "Add clip").click();
  await expect(clip).toHaveValue("Lower");
  await expect(clock).toHaveAttribute("min", "1");
  await expect(clock).toHaveAttribute("max", "2");
  await tracks.getByRole("button", { name: "Bend" }).click();
  expect(Number(await clock.inputValue())).toBeCloseTo(1.5, 2);
  expect(Number(await weight.inputValue())).toBeCloseTo(0.875, 2);
  const gltf = JSON.parse((await download(page, "GLTF")).toString());
  expect(gltf.animations.map((a: { name: string }) => a.name)).toEqual([
    "Raise",
    "Lower",
  ]);
  for (const clip of gltf.animations)
    expect(
      clip.channels.some(
        (c: { target: { path: string } }) => c.target.path === "weights",
      ),
    ).toBe(true);
  expect(
    gltf.meshes[0].weights ??
      gltf.nodes.find((n: { mesh?: number }) => n.mesh === 0).weights,
  ).toEqual([0.75]);
  const saved = JSON.parse(
    (await download(page, "Project (.json)")).toString(),
  );
  expect(saved.items[0]).not.toHaveProperty("sampledWeights");
  expect(saved.items[0].keyframes[1].weights).toEqual([0.75]);
  expect(saved.items[0].keyframes[1].interpolation.scale).toEqual([0]);
  expect(saved.settings.activeClip).toBe("Lower");
  await button(page, "Delete clip").click();
  await expect(clip).toHaveValue("");
  await button(page, "Undo").click();
  await expect(clip).toHaveValue("Lower");
  await page.reload();
  await ready(page);
  await page.getByRole("tab", { name: "Project" }).click();
  await expect(clip).toHaveValue("Lower");
  await expect(clock).toHaveValue("1.000");
  expect(errors).toEqual([]);
});

test("the traced still uses the decoded scene background and distance fog", async ({
  page,
}) => {
  const red = await page.evaluate(() => {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 4;
    const painter = tile.getContext("2d")!;
    painter.fillStyle = "#ff0000";
    painter.fillRect(0, 0, 4, 4);
    return tile.toDataURL();
  });
  const object = {
    visible: true,
    scale: [1, 1, 1],
    rotation: [0, 0, 0],
    color: "#ffffff",
    roughness: 0.5,
    metalness: 0.1,
  };
  const project = {
    format: "fourJS.scene-editor",
    version: 2,
    name: "Fog test",
    settings: {
      background: "#0000ff",
      backgroundMode: "texture",
      backgroundImage: red,
      backgroundIntensity: 1,
      fog: "linear",
      fogColor: "#00ff00",
      fogNear: 0,
      fogFar: 1,
      cameraId: "lens",
      toneMapping: "none",
    },
    items: [
      {
        ...object,
        id: "lens",
        kind: "Perspective Camera",
        name: "Lens",
        position: [0, 0, 5],
        camera: { fov: 50, near: 0.1, far: 100 },
      },
      { ...object, id: "box", kind: "Box", name: "Box", position: [0, 0, 0] },
    ],
  };
  await page.locator("#file").setInputFiles({
    name: "Fog.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#stats")).toContainText("Objects 2");
  await menu(page, "Render", "Image…");
  const dialog = page.getByRole("dialog", { name: "Render image" });
  await dialog.getByLabel("Shading").selectOption("trace");
  await dialog.getByLabel("Width").fill("64");
  await dialog.getByLabel("Height").fill("64");
  await dialog.getByLabel("Samples").fill("1");
  const output = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Render", exact: true }).click();
  const png = await readFile(await (await output).path());
  const pixels = await page.evaluate(async (data) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    const image = await createImageBitmap(
      new Blob([new Uint8Array(data)], { type: "image/png" }),
    );
    ctx.drawImage(image, 0, 0);
    image.close();
    return [1, 32].map((n) => Array.from(ctx.getImageData(n, n, 1, 1).data));
  }, Array.from(png));
  expect(pixels).toEqual([
    [255, 0, 0, 255],
    [0, 255, 0, 255],
  ]);
});

test("opens Object JSON world settings only on explicit replacement and keeps them through asset drops", async ({
  page,
}) => {
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 4;
    canvas.height = 2;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#45c696";
    ctx.fillRect(0, 0, 4, 2);
    return canvas.toDataURL("image/png");
  });
  const scene = {
    metadata: { type: "Object", version: 4.7 },
    object: {
      type: "Scene",
      uuid: "source",
      name: "Lagoon",
      background: "sky",
      environment: "light",
      backgroundRotation: [0, Math.PI / 6, 0, "XYZ"],
      environmentRotation: [0, -Math.PI / 2, 0, "XYZ"],
      backgroundBlurriness: 0.25,
      environmentIntensity: 1.5,
      fog: { type: "FogExp2", density: 0.04, color: 0x445566 },
      children: [
        {
          type: "PerspectiveCamera",
          uuid: "eye",
          name: "Lookout",
          near: 0.1,
          far: 100,
          aspect: 1,
          fov: 50,
        },
      ],
    },
    textures: [
      { uuid: "sky", image: "day", mapping: 303, colorSpace: "srgb" },
      {
        uuid: "light",
        image: "night",
        mapping: 303,
        colorSpace: "srgb-linear",
      },
    ],
    images: [
      { uuid: "day", url: "images/day.png" },
      { uuid: "night", url: image },
    ],
  };
  const json = (data: unknown) => ({
    name: "source.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.locator("#file").setInputFiles([
    json({
      scene,
      scripts: { eye: [{ source: "throw Error('not allowed')" }] },
    }),
    {
      name: "day.png",
      mimeType: "image/png",
      buffer: Buffer.from(image.split(",")[1], "base64"),
    },
  ]);
  await expect(button(page, "Lookout")).toBeVisible();
  const save = async () =>
    JSON.parse((await download(page, "Project (.json)")).toString());
  const original = await save();
  expect(original.name).toBe("Lagoon");
  expect(original.items).toHaveLength(1);
  expect(original.items[0]).not.toHaveProperty("scripts");
  expect(original.settings).toMatchObject({
    backgroundMode: "equirectangular",
    backgroundImage: image,
    backgroundColorSpace: "srgb",
    backgroundBlur: 0.25,
    environment: "equirectangular",
    environmentImage: image,
    environmentColorSpace: "linear",
    environmentIntensity: 1.5,
    environmentRotation: -90,
    fog: "exp2",
    fogColor: "#445566",
    fogDensity: 0.04,
  });
  expect(original.settings.backgroundRotation).toBeCloseTo(30);
  const exported = JSON.parse(
    (await download(page, "Object (.json)")).toString(),
  );
  expect(exported.object.type).toBe("Scene");
  expect(exported.object.name).toBe(original.name);
  expect(exported.object.background).not.toBe(exported.object.environment);
  expect(exported.object.fog).toMatchObject(scene.object.fog);
  await menu(page, "File", "New scene");
  await page.locator("#file").setInputFiles(json(exported));
  await expect(button(page, "Lookout")).toBeVisible();
  expect((await save()).settings).toEqual(original.settings);
  const asset = {
    object: {
      type: "Scene",
      uuid: "drop",
      name: "Other scene",
      background: 0xff0000,
      children: [
        {
          type: "PointLight",
          uuid: "torch",
          name: "Torch",
          intensity: 1,
          color: 0xff0000,
        },
      ],
    },
  };
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([JSON.stringify(data)], "extra.json", {
        type: "application/json",
      }),
    );
    window.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer }));
  }, asset);
  await expect(button(page, "Torch")).toBeVisible();
  const merged = await save();
  expect(merged.settings).toEqual(original.settings);
  await page
    .locator("#file")
    .setInputFiles(json({ object: asset.object.children[0] }));
  await expect(page.locator("#toast")).toContainText("Import model");
  expect(await save()).toEqual(merged);
});

test("keys material fades and visibility without overwriting static appearance", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await menu(page, "Add", "Box");
  const field = (label: string) =>
    page.locator("#properties").getByLabel(label, { exact: true });
  const original = await field("Hex color").inputValue();
  await button(page, "Keyed appearance").click();
  for (const label of [
    "Animate visibility",
    "Animate opacity",
    "Animate color",
  ])
    await field(label).check();
  await number(page, "Hex color", "#ff0000");
  await number(page, "Time in seconds", "2");
  await number(page, "Hex color", "#0000ff");
  await number(page, "Opacity", "0");
  await field("Visible").uncheck();
  await button(page, "Animation tracks").click();
  const tracks = page.locator("#tracks");
  await expect(tracks.locator(".track-row")).toHaveCount(6);
  await expect(
    tracks.getByRole("button", { name: "Visible" }).locator("path").first(),
  ).toHaveAttribute("d", /H[0-9.]+V/);
  await number(page, "Time in seconds", "1");
  await expect(field("Visible")).toBeChecked();
  await expect(field("Opacity")).toHaveValue("0.5");
  await expect(field("Hex color")).toHaveValue("#BC00BC");
  await field("Hold color").check();
  await expect(field("Hold color")).toBeChecked();
  await button(page, "Undo").click();
  await button(page, "Redo").click();
  await number(page, "Time in seconds", "1.5");
  await expect(field("Hex color")).toHaveValue("#BC00BC");
  await expect(field("Opacity")).toHaveValue("0.25");
  await number(page, "Time in seconds", "2");
  await expect(field("Visible")).not.toBeChecked();
  const model = JSON.parse((await download(page, "Object (.json)")).toString());
  expect(model.animations[0].tracks).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: "bool", values: [true, true, false] }),
      expect.objectContaining({ type: "number", values: [1, 0.5, 0] }),
      expect.objectContaining({ type: "color" }),
    ]),
  );
  expect(model.materials[0].color).toBe(parseInt(original.slice(1), 16));
  expect(model.materials[0].opacity).toBe(1);
  expect(model.materials[0].transparent).toBe(true);
  await expect(field("Visible")).not.toBeChecked();
  const saved = JSON.parse(
    (await download(page, "Project (.json)")).toString(),
  );
  expect(saved.items[0].visible).toBe(true);
  expect(saved.items[0].color.toUpperCase()).toBe(original);
  expect(saved.items[0].keyframes[1]).toMatchObject({
    time: 1,
    appearance: { color: [0.5, 0, 0.5] },
    interpolation: { color: "step" },
  });
  await button(page, "Stop").click();
  await expect(field("Visible")).toBeChecked();
  await expect(field("Opacity")).toHaveValue("1");
  await expect(field("Hex color")).toHaveValue(original);
  expect(errors).toEqual([]);
});

test("edits and picks a camera-facing Sprite and reopens its textured Object JSON", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await menu(page, "Add", "Sprite");
  await number(page, "Center X", "0.4");
  await expect(page.getByLabel("Roughness", { exact: true })).toBeHidden();
  await expect(button(page, "Convert to mesh")).toHaveCount(0);
  await number(page, "Hex color", "ffffff");
  await page.getByText("Advanced material", { exact: true }).click();
  await number(page, "Screen rotation (°)", "30");
  const png = await page.evaluate(() => {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 8;
    const context = tile.getContext("2d")!;
    context.fillStyle = "#13ec56";
    context.fillRect(0, 0, 8, 8);
    return tile.toDataURL().split(",")[1];
  });
  await page.getByLabel("Color map file", { exact: true }).setInputFiles({
    name: "flag.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(page.getByAltText("Color map")).toHaveCount(1);
  const buffer = await download(page, "Object (.json)");
  expect(JSON.parse(buffer.toString())).toMatchObject({
    object: {
      type: "Scene",
      children: [{ type: "Sprite", center: [0.4, 0.5] }],
    },
    materials: [
      {
        type: "SpriteMaterial",
        map: expect.any(String),
        color: 0xffffff,
        rotation: Math.PI / 6,
      },
    ],
    textures: [{ colorSpace: "srgb" }],
    images: [{ url: expect.stringMatching(/^data:image\/png/) }],
  });
  await menu(page, "File", "New scene");
  await page
    .locator("#file")
    .setInputFiles({ name: "art.json", mimeType: "application/json", buffer });
  await expect(button(page, "Sprite")).toBeVisible();
  const image = await download(page, "Viewport image (.png)");
  const center = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = "data:image/png;base64," + base64;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let x = 0,
      y = 0,
      count = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i] < 40 && data[i + 1] > 220 && data[i + 2] < 110) {
        x += (i / 4) % image.width;
        y += Math.floor(i / 4 / image.width);
        count++;
      }
    return { x: x / count / image.width, y: y / count / image.height, count };
  }, image.toString("base64"));
  expect(center.count).toBeGreaterThan(500);
  const viewport = page.locator("#stage > canvas");
  const box = (await viewport.boundingBox())!;
  await viewport.click({
    position: { x: box.width * 0.15, y: box.height * 0.6 },
  });
  await expect(page.getByLabel("Center X", { exact: true })).toBeHidden();
  await viewport.click({
    position: { x: box.width * center.x, y: box.height * center.y },
  });
  await expect(page.getByLabel("Center X", { exact: true })).toHaveValue("0.4");
  expect(errors).toEqual([]);
});

test("draws, trims, splits and reorders named clips with reversible marker edits", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await menu(page, "Add", "Box");
  await button(page, "Add keyframe").click();
  await number(page, "Time in seconds", "8");
  await number(page, "Position X", "4");
  await button(page, "Add keyframe").click();
  await button(page, "Animation clips").click();
  const panel = page.locator("#clip-editor");
  const group = (name: string) =>
    panel.getByRole("group", { name, exact: true });
  const clock = page.getByLabel("Time in seconds", { exact: true });
  const drag = async (from: number, to: number) => {
    const box = (await button(page, "Drag to create a clip").boundingBox())!;
    const x = (time: number) => box.x + (box.width * time) / 10;
    await page.mouse.move(x(from), box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x(to), box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
  };
  await drag(8, 0);
  await expect(group("Clip 1")).toBeVisible();
  await expect(clock).toHaveAttribute("max", "8");
  await number(page, "Time in seconds", "3");
  await button(page, "Split at playhead").click();
  await expect(clock).toHaveAttribute("min", "3");
  await expect(clock).toHaveValue("3.000");
  await expect(
    group("Clip 1").getByRole("slider", { name: "Clip end" }),
  ).toHaveAttribute("aria-valuenow", "3");
  await button(page, "Move clip up").click();
  await expect(panel.locator(".clip-name")).toHaveText([
    "Full timeline",
    "Clip 2",
    "Clip 1",
  ]);
  const current = group("Clip 2");
  const marker = current.getByRole("slider", { name: "Clip start" });
  await marker.press("Shift+ArrowLeft");
  await expect(clock).toHaveAttribute("min", "2.9");
  await expect(marker).toBeFocused();
  await marker.press("ArrowRight");
  await expect(clock).toHaveAttribute("min", "2.901");
  await button(page, "Undo").click();
  await expect(clock).toHaveAttribute("min", "2.9");
  await button(page, "Redo").click();
  await expect(clock).toHaveAttribute("min", "2.901");
  const moveEnd = async (cancel: boolean) => {
    const grip = (await current
      .getByRole("slider", { name: "Clip end" })
      .boundingBox())!;
    const x = grip.x + grip.width / 2,
      y = grip.y + grip.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 200, y, { steps: 5 });
    if (cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
  };
  await moveEnd(true);
  await expect(clock).toHaveAttribute("max", "8");
  await moveEnd(false);
  await expect(clock).toHaveAttribute("max", "10");
  await button(page, "Undo").click();
  await expect(clock).toHaveAttribute("max", "8");
  await button(page, "Full timeline").click();
  await button(page, "Edit clip ranges").click();
  await number(page, "Time in seconds", "5.125");
  await button(page, "Use playhead for start").click();
  await number(page, "Time in seconds", "6.875");
  await button(page, "Use playhead for end").click();
  await page.getByLabel("Clip name").fill("Middle");
  await button(page, "Add clip").click();
  await expect(clock).toHaveAttribute("min", "5.125");
  await expect(clock).toHaveAttribute("max", "6.875");
  const model = JSON.parse((await download(page, "GLTF")).toString());
  expect(model.animations.map((clip: { name: string }) => clip.name)).toEqual([
    "Clip 2",
    "Clip 1",
    "Middle",
  ]);
  const saved = JSON.parse(
    (await download(page, "Project (.json)")).toString(),
  );
  expect(saved.items[0].keyframes.map((k: { time: number }) => k.time)).toEqual(
    [0, 8],
  );
  expect(saved.settings.clips).toEqual([
    { name: "Clip 2", start: 2.901, end: 8 },
    { name: "Clip 1", start: 0, end: 3 },
    { name: "Middle", start: 5.125, end: 6.875 },
  ]);
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(panel).toBeVisible();
  expect(
    await page
      .locator("#timeline")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  expect(
    await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await button(page, "Animation tracks").click();
  await expect(panel).toBeHidden();
  await expect(page.locator("#tracks")).toBeVisible();
  expect(errors).toEqual([]);
});

test("edits synchronized clip layers, renders a blend, exports raw tracks and plays the published fade", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const object = {
    visible: true,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color: "#ff0000",
    roughness: 0.5,
    metalness: 0,
  };
  const frame = (time: number, x: number, color: number[]) => ({
    time,
    position: [x, 0, 0],
    rotation: object.rotation,
    scale: object.scale,
    appearance: { color },
  });
  const keyframes = [
    frame(0, 0.2, [1, 0, 0]),
    frame(1, 0.2, [1, 0, 0]),
    frame(3, -0.2, [0, 0, 1]),
    frame(5, -0.4, [0, 0, 1]),
    frame(6, 0, [0, 1, 0]),
    frame(7, 0, [0, 1, 0]),
  ];
  const project = {
    format: "fourJS.scene-editor",
    version: 2,
    name: "Blend",
    settings: {
      duration: 7,
      cameraId: "camera",
      background: "#000000",
      activeClip: "Base",
      loop: false,
      clips: [
        { name: "Base", start: 0, end: 1 },
        { name: "Rise", start: 3, end: 5 },
        { name: "Rest", start: 6, end: 7 },
      ],
    },
    items: [
      {
        ...object,
        id: "box",
        kind: "Box",
        name: "Box",
        material: "basic",
        position: [0, 0, 0],
        keyframes,
      },
      {
        ...object,
        id: "camera",
        kind: "Perspective Camera",
        name: "Camera",
        position: [0, 0, 4],
        camera: { fov: 50, near: 0.1, far: 100 },
      },
    ],
  };
  const open = (buffer: Buffer) =>
    page.locator("#file").setInputFiles({
      name: "Blend.json",
      mimeType: "application/json",
      buffer,
    });
  await open(Buffer.from(JSON.stringify(project)));
  await expect(button(page, "Box")).toBeVisible();
  await button(page, "Box").click();
  const tab = (name: string) =>
    page.getByRole("tab", { name, exact: true }).click();
  await tab("Project");
  const source = page.getByLabel("New layer source");
  await source.selectOption("Rise");
  await button(page, "Add layer").click();
  await number(page, "Start weight", "1");
  await number(page, "End weight", "0");
  await number(page, "Source start (0–1)", "1");
  await number(page, "Source end (0–1)", "0");
  await button(page, "Add layer").click();
  const groups = page.locator(".clip-layer legend");
  await expect(groups).toHaveText(["Rise", "Rest"]);
  await button(page, "Move layer up").last().click();
  await expect(groups).toHaveText(["Rest", "Rise"]);
  await button(page, "Undo").click();
  await expect(groups).toHaveText(["Rise", "Rest"]);
  await button(page, "Redo").click();
  await button(page, "Remove layer").first().click();
  await expect(groups).toHaveText(["Rise"]);
  await page.getByLabel("Layer target").selectOption("box");
  await page.getByLabel("Layer mode").selectOption("add");
  await tab("Scene");
  const x = page.getByLabel("Position X", { exact: true });
  await expect(x).toHaveValue("0.000");
  await expect(page.getByLabel("Hex color")).toHaveValue("#FF0000");
  await tab("Project");
  await page.getByLabel("Layer mode").selectOption("blend");
  await tab("Scene");
  await expect(x).toHaveValue("-0.400");
  await expect(x).toBeDisabled();
  await expect(button(page, "Add keyframe")).toBeDisabled();
  await button(page, "Edit base clip").click();
  await expect(x).toBeEnabled();
  await expect(x).toHaveValue("0.200");
  await button(page, "Preview layers").click();
  await number(page, "Time in seconds", "0.5");
  await expect(x).toHaveValue("-0.050");
  await expect(page.getByLabel("Hex color")).toHaveValue("#BC00BC");
  await page.getByLabel("Time in seconds").blur();
  await page.keyboard.press("k");
  await expect(page.locator("#toast")).toContainText("Edit base clip");
  await button(page, "Animation tracks").click();
  await expect(page.locator("#tracks")).toContainText("Base keys");
  await button(page, "Animation tracks").click();
  const doc = JSON.parse((await download(page, "Object (.json)")).toString());
  await expect(page.locator("#toast")).toContainText(
    "Model export omits layers",
  );
  expect(doc.animations.map((clip: { name: string }) => clip.name)).toEqual([
    "Base",
    "Rise",
    "Rest",
  ]);
  expect(doc.animations[0].tracks).toContainEqual(
    expect.objectContaining({ type: "color", values: [1, 0, 0, 1, 0, 0] }),
  );
  await expect(x).toHaveValue("-0.050");
  const baked = JSON.parse(
    (await download(page, "GLTF (bake layers)")).toString(),
  );
  await expect(page.locator("#toast")).toContainText(
    "Visibility, color and opacity",
  );
  const base = baked.animations[0];
  const translation = base.channels.find(
    (c: { target: { path: string } }) => c.target.path === "translation",
  );
  const sampler = base.samplers[translation.sampler];
  function values(index: number) {
    const entry = baked.accessors[index];
    const view = baked.bufferViews[entry.bufferView];
    const bytes = Buffer.from(
      baked.buffers[view.buffer].uri.split(",")[1],
      "base64",
    );
    const step = entry.type === "SCALAR" ? 4 : 12;
    return Array.from({ length: entry.count }, (_, i) =>
      bytes.readFloatLE(
        (view.byteOffset ?? 0) + (entry.byteOffset ?? 0) + step * i,
      ),
    );
  }
  const times = values(sampler.input);
  const coordinates = values(sampler.output);
  expect(coordinates[0]).toBeCloseTo(-0.4, 5);
  expect(coordinates[times.indexOf(0.5)]).toBeCloseTo(-0.05, 5);
  expect(coordinates.at(-1)).toBeCloseTo(0.2, 5);
  await expect(x).toHaveValue("-0.050");
  const saved = await download(page, "Project (.json)");
  const restored = JSON.parse(saved.toString());
  expect(restored.items[0].keyframes).toEqual(keyframes);
  expect(restored.settings.clips[0].layers).toEqual([
    {
      source: "Rise",
      targetId: "box",
      from: 1,
      to: 0,
      startWeight: 1,
      endWeight: 0,
    },
  ]);
  const pixel = (png: Buffer) =>
    page.evaluate(async (bytes) => {
      const image = await createImageBitmap(
        new Blob([Uint8Array.from(bytes)], { type: "image/png" }),
      );
      const context = document.createElement("canvas").getContext("2d")!;
      context.drawImage(
        image,
        -Math.floor(image.width / 2),
        -Math.floor(image.height / 2),
      );
      image.close();
      return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
    }, Array.from(png));
  await menu(page, "Render", "Image…");
  const dialog = page.getByRole("dialog", { name: "Render image" });
  await dialog.getByLabel("Width").fill("64");
  await dialog.getByLabel("Height").fill("64");
  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Render", exact: true }).click();
  const purple = await pixel(await readFile(await (await pending).path()));
  expect(purple[0]).toBeGreaterThan(100);
  expect(purple[2]).toBeGreaterThan(100);
  expect(purple[1]).toBeLessThan(30);
  await menu(page, "File", "New scene");
  await open(saved);
  await expect(x).toHaveValue("-0.400");
  // Publish the same blend through a group mask. Only the child has motion.
  restored.items[0].parentId = "rig";
  restored.items.push(
    { ...object, id: "rig", kind: "Group", name: "Rig", position: [0, 0, 0] },
    {
      ...object,
      id: "partner",
      kind: "Group",
      name: "Partner",
      position: [0, 0, 0],
    },
  );
  await open(Buffer.from(JSON.stringify(restored)));
  await tab("Project");
  const targets = page.getByRole("dialog", { name: "Edit targets" });
  await button(page, "Edit targets").click();
  await targets.getByLabel("Box", { exact: true }).uncheck();
  const applyMask = targets.getByRole("button", { name: "Apply targets" });
  await expect(applyMask).toBeDisabled();
  await targets.getByLabel("Search objects").fill("rig");
  await targets.getByLabel("Rig", { exact: true }).check();
  await targets.getByLabel("Search objects").fill("partner");
  await targets.getByLabel("Partner", { exact: true }).check();
  await targets.getByLabel("Include descendants").check();
  await applyMask.click();
  const target = page.getByLabel("Layer target", { exact: true });
  await expect(target.locator("option:checked")).toHaveText("Multiple objects");
  await button(page, "Undo").click();
  await expect(target).toHaveValue("box");
  await button(page, "Redo").click();
  await expect(target.locator("option:checked")).toHaveText("Multiple objects");
  await target.selectOption({ label: "All animated objects" });
  await expect(page.getByLabel("Include descendants")).toHaveCount(0);
  await button(page, "Undo").click();
  await page.getByLabel("Include descendants").uncheck();
  await tab("Scene");
  await expect(x).toHaveValue("0.200");
  await button(page, "Undo").click();
  await expect(x).toHaveValue("-0.400");
  const masked = await download(page, "Project (.json)");
  expect(JSON.parse(masked.toString()).settings.clips[0].layers[0]).toEqual({
    source: "Rise",
    from: 1,
    to: 0,
    startWeight: 1,
    endWeight: 0,
    targetIds: ["rig", "partner"],
    includeDescendants: true,
  });
  await open(masked);
  await expect(x).toHaveValue("-0.400");
  const zip = readModelArchive(
    new Uint8Array(await download(page, "Website (.zip)")),
  );
  const missing = await serveWebsite(page, zip);
  await expect(page.getByRole("status")).toHaveText("Blend", {
    timeout: 30000,
  });
  const center = async () =>
    pixel(
      await page.screenshot({ clip: { x: 658, y: 398, width: 4, height: 4 } }),
    );
  await expect.poll(async () => (await center())[2]).toBeGreaterThan(180);
  await button(page, "Play").click();
  await expect(button(page, "Play")).toBeVisible({ timeout: 10000 });
  await expect
    .poll(async () => (await center())[0], { timeout: 10000 })
    .toBeGreaterThan(180);
  expect(missing).toEqual([]);
  expect(errors).toEqual([]);
});

test("traces mapped materials and reopens packed glTF factors with the normal Y sign intact", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const [packed, normal, cyan, cutout] = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 2;
    const ctx = canvas.getContext("2d")!;
    return ["#c0e0ff", "#8080ff", "#00ffff", "#ff00ff"].map((color) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 2, 2);
      return canvas.toDataURL();
    });
  });
  const object = {
    visible: true,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color: "#000000",
    roughness: 0.8,
    metalness: 1,
  };
  const project = {
    format: "fourJS.scene-editor",
    version: 2,
    name: "Materials",
    settings: {
      cameraId: "lens",
      background: "#ff0000",
      environment: "none",
      toneMapping: "none",
    },
    items: [
      {
        ...object,
        id: "lens",
        kind: "Perspective Camera",
        name: "Lens",
        position: [0, 0, 5],
        camera: { fov: 60, near: 0.1, far: 100 },
      },
      {
        ...object,
        id: "lit",
        kind: "Box",
        name: "Mapped",
        position: [-1, 0, 0],
        emissive: "#ffffff",
        surface: {
          normalScale: 0.5,
          normalScaleY: -0.5,
          maps: {
            normal,
            roughness: packed,
            metalness: packed,
            emissive: cyan,
          },
        },
      },
      {
        ...object,
        id: "mask",
        kind: "Box",
        name: "Mask",
        position: [1, 0, 0],
        emissive: "#ffffff",
        surface: {
          alphaTest: 0.1,
          transparent: false,
          maps: { alpha: cutout },
        },
      },
    ],
  };
  await page.locator("#file").setInputFiles({
    name: "Materials.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(button(page, "Mapped")).toBeVisible();
  await button(page, "Mapped").click();
  await page.getByText("Advanced material", { exact: true }).click();
  await page.getByText("Texture maps", { exact: true }).click();
  const y = page.getByLabel("Normal scale Y", { exact: true });
  await expect(y).toHaveValue("-0.5");
  await number(page, "Normal scale Y", "0.5");
  await button(page, "Undo").click();
  await expect(y).toHaveValue("-0.5");
  await menu(page, "Render", "Image…");
  const dialog = page.getByRole("dialog", { name: "Render image" });
  await dialog.getByLabel("Shading").selectOption("trace");
  await dialog.getByLabel("Width").fill("64");
  await dialog.getByLabel("Height").fill("64");
  await dialog.getByLabel("Samples").fill("1");
  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Render", exact: true }).click();
  const png = await readFile(await (await pending).path());
  const pixels = await page.evaluate(async (data) => {
    const image = await createImageBitmap(
      new Blob([Uint8Array.from(data)], { type: "image/png" }),
    );
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    image.close();
    return [21, 43].map((x) => Array.from(ctx.getImageData(x, 32, 1, 1).data));
  }, Array.from(png));
  expect(pixels[0][0]).toBeLessThan(20);
  expect(pixels[0].slice(1)).toEqual([255, 255, 255]);
  expect(pixels[1]).toEqual([255, 0, 0, 255]);
  const file = await download(page, "GLTF");
  const gltf = JSON.parse(file.toString());
  expect(gltf.materials).toContainEqual(
    expect.objectContaining({
      normalTexture: expect.objectContaining({ scale: 0.5 }),
      pbrMetallicRoughness: expect.objectContaining({
        metallicRoughnessTexture: expect.any(Object),
      }),
    }),
  );
  await menu(page, "File", "New scene");
  await page.locator("#models").setInputFiles({
    name: "Materials.gltf",
    mimeType: "model/gltf+json",
    buffer: file,
  });
  await expect(page.locator("#items")).toContainText("Mapped");
  const restored = JSON.parse(
    (await download(page, "Project (.json)")).toString(),
  );
  const surface = restored.items.find(
    (i: { surface?: { maps?: { normal?: string } } }) =>
      i.surface?.maps?.normal,
  )?.surface;
  expect(surface.maps.roughness).toMatch(/^data:image\/png;base64,/);
  expect(surface.maps.metalness).toBe(surface.maps.roughness);
  expect(surface.normalScaleY).toBe(-0.5);
  const json = JSON.parse((await download(page, "Object (.json)")).toString());
  const material = json.materials.find(
    (m: { normalMap?: string }) => m.normalMap,
  );
  expect(material.roughnessMap).toBeTruthy();
  expect(material.roughnessMap).toBe(material.metalnessMap);
  expect(material.normalScale).toEqual([0.5, -0.5]);
  expect(errors).toEqual([]);
});

test("edits secondary UV bindings and preserves them in raster, trace, projects, glTF and Object JSON", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const texture = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "red";
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = "blue";
    ctx.fillRect(1, 0, 1, 1);
    return canvas.toDataURL();
  });
  const uvs1 = [0.75, 0.5, 0.75, 0.5, 0.75, 0.5];
  const base = {
    visible: true,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color: "#ffffff",
    roughness: 1,
    metalness: 0,
  };
  const project = {
    format: "fourJS.scene-editor",
    version: 2,
    name: "Atlas",
    settings: {
      cameraId: "lens",
      background: "#00ff00",
      environment: "none",
      toneMapping: "none",
    },
    items: [
      {
        ...base,
        id: "lens",
        kind: "Perspective Camera",
        name: "Lens",
        position: [0, 0, 5],
        camera: { fov: 60, near: 0.1, far: 100 },
      },
      {
        ...base,
        id: "plate",
        kind: "Mesh",
        name: "Panel",
        position: [0, 0, 0],
        material: "basic",
        texture,
        mesh: {
          positions: [-2, -2, 0, 2, -2, 0, 0, 2, 0],
          uvs: [0.25, 0.5, 0.25, 0.5, 0.25, 0.5],
          uvs1,
        },
      },
    ],
  };
  async function open(buffer: Buffer) {
    await page.locator("#file").setInputFiles({
      name: "Atlas.json",
      mimeType: "application/json",
      buffer,
    });
    await button(page, "Panel").click();
    for (const name of [
      "Advanced material",
      "Texture maps",
      "Texture coordinates",
    ]) {
      const header = page.getByText(name, { exact: true });
      if (
        !(await header.evaluate((el) => el.parentElement!.hasAttribute("open")))
      )
        await header.click();
    }
  }
  const field = (label: string) => page.getByLabel(label, { exact: true });
  async function center(shading: string) {
    await menu(page, "Render", "Image…");
    const dialog = page.getByRole("dialog", { name: "Render image" });
    await dialog.getByLabel("Shading").selectOption(shading);
    await dialog.getByLabel("Width").fill("32");
    await dialog.getByLabel("Height").fill("32");
    if (shading === "trace") await dialog.getByLabel("Samples").fill("1");
    const pending = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Render", exact: true }).click();
    const png = await readFile(await (await pending).path());
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(
        new Blob([Uint8Array.from(data)], { type: "image/png" }),
      );
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      image.close();
      return Array.from(ctx.getImageData(16, 16, 1, 1).data);
    }, Array.from(png));
  }
  await open(Buffer.from(JSON.stringify(project)));
  const red = await center("material");
  expect(red[0]).toBeGreaterThan(245);
  expect(red[2]).toBeLessThan(10);
  await field("UV set").selectOption("UV1");
  await field("Wrap U").selectOption("repeat");
  await field("Magnification").selectOption("nearest");
  await field("Minification").selectOption("linear-mipmap-linear");
  await number(page, "Offset U", "1");
  const blue = await center("material");
  expect(blue[2]).toBeGreaterThan(245);
  expect(blue[0]).toBeLessThan(10);
  await number(page, "Offset U", "0.5");
  expect(await center("trace")).toEqual([255, 0, 0, 255]);
  await button(page, "Undo").click();
  await expect(field("Offset U")).toHaveValue("1");
  const saved = await download(page, "Project (.json)");
  await menu(page, "File", "New scene");
  await open(saved);
  await expect(field("UV set")).toHaveValue("UV1");
  await expect(field("Offset U")).toHaveValue("1");
  await expect(field("Wrap U")).toHaveValue("repeat");
  expect(await center("trace")).toEqual([0, 0, 255, 255]);
  const gltf = await download(page, "GLTF");
  const doc = JSON.parse(gltf.toString());
  expect(doc.meshes[0].primitives[0].attributes.TEXCOORD_1).toBeDefined();
  expect(doc.materials[0].pbrMetallicRoughness.baseColorTexture).toMatchObject({
    texCoord: 1,
    extensions: { KHR_texture_transform: { offset: [1, 0] } },
  });
  expect(doc.samplers[0]).toMatchObject({
    wrapS: 10497,
    magFilter: 9728,
    minFilter: 9987,
  });
  const json = await download(page, "Object (.json)");
  const record = JSON.parse(json.toString());
  expect(record.textures[0]).toMatchObject({ channel: 1, offset: [1, 0] });
  for (const [name, buffer] of [
    ["Panel.gltf", gltf],
    ["Panel.json", json],
  ] as const) {
    await menu(page, "File", "New scene");
    await page
      .locator("#models")
      .setInputFiles({ name, mimeType: "application/json", buffer });
    await expect(page.locator("#items")).toContainText("Panel");
    const restored = JSON.parse(
      (await download(page, "Project (.json)")).toString(),
    );
    const plate = restored.items.find((i: { texture?: string }) => i.texture);
    expect(plate.mesh.uvs).toEqual([0.25, 0.5, 0.25, 0.5, 0.25, 0.5]);
    expect(plate.mesh.uvs1).toEqual(uvs1);
    expect(plate.surface.sampling.texture).toMatchObject({
      channel: 1,
      offsetU: 1,
      wrapS: "repeat",
      filter: "nearest",
      minFilter: "linear-mipmap-linear",
    });
  }
  expect(errors).toEqual([]);
});
