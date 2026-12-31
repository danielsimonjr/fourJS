import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const site = "http://localhost:4211/";

test("the published player requests script permission, isolates the worker and stops stalled code", async ({
  page,
}) => {
  await page.setViewportSize({ width: 640, height: 400 });
  let attempts = 0;
  let approvals = 0;
  const probe = site + "script-probe";
  let source = `function init() {
    if (typeof document === "undefined" && typeof localStorage === "undefined") {
      scene.getObjectByName("Other").addEventListener("launch", function() {
        fetch("${probe}").catch(() => this.position.x = NaN);
      });
    }
  }
  function keydown(event) {
    if(event.code === "Space") scene.getObjectById("other").dispatchEvent({type:"launch"});
  }`;
  await page.route(probe, (route) => {
    attempts++;
    return route.fulfill({ body: "unexpected request" });
  });
  await page.route("**/scene.json", (route) =>
    route.fulfill({
      json: {
        format: "fourJS.scene-editor",
        version: 2,
        name: "Sandbox",
        items: [
          {
            kind: "Box",
            id: "box",
            name: "Box",
            visible: true,
            position: [0, 1, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            color: "#8054e8",
            roughness: 0.5,
            metalness: 0.1,
            scripts: [{ name: "Test", source }],
          },
          {
            kind: "Group",
            id: "other",
            parentId: "box",
            name: "Other",
            visible: true,
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            color: "#000000",
            roughness: 0.5,
            metalness: 0,
          },
        ],
      },
    }),
  );
  page.on("dialog", (dialog) => {
    approvals++;
    return approvals === 1 ? dialog.dismiss() : dialog.accept();
  });

  const play = page.getByRole("button", { name: "Play", exact: true });
  const frame = page.locator('iframe[title="Script playback"]');
  const status = page.getByRole("status");
  await page.goto(site + "player.html");
  await expect(play).toBeEnabled({ timeout: 30000 });
  expect(approvals).toBe(0);
  await expect(frame).toHaveCount(0);
  await play.click();
  await expect(status).toHaveText("Sandbox");
  await expect(frame).toHaveCount(0);
  await page.getByRole("button", { name: "Stop" }).click();

  // An opted-in keyboard event reaches an unscripted child object. Only a
  // network-blocked worker should produce the deliberately invalid transform.
  await play.click();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(frame).toHaveCount(1);
  await page.keyboard.press("Space");
  await expect(status).toContainText("Script playback stopped.", {
    timeout: 10000,
  });
  expect(approvals).toBe(2);
  expect(attempts).toBe(0);
  await expect(frame).toHaveCount(0);

  source =
    "function update() { const until = performance.now() + 4000; while (performance.now() < until) {} }";
  await page.reload();
  await expect(play).toBeEnabled({ timeout: 30000 });
  await play.click();
  await expect(status).toContainText("Script playback timed out.", {
    timeout: 10000,
  });
  await expect(frame).toHaveCount(0);
});

test("renders a looping script with continuous deltas into a decodable WebM", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  // Exactly one loop per encoded frame. A wrapped delta would leave the
  // scripted object stationary and fail the second update.
  const source = `let first = true;
function init() {
  if (!(this instanceof FOUR.Object3D) || THREE.Vector3 !== FOUR.Vector3) throw Error("Expected fourJS objects");
  if (camera !== scene.getObjectByName("Lens") || !camera.isPerspectiveCamera) throw Error("Active camera");
  if (this.getWorldPosition(new FOUR.Vector3()).distanceTo(new FOUR.Vector3(0,1,0)) > 1e-6) throw Error("World position");
  this.rotation.setScalar(0);
  this.rotateY(Math.PI / 2);
  this.translateZ(2);
  if (Math.abs(this.position.x - 2) > 1e-6) throw Error("Local translation");
  this.position.set(0,1,0);
  this.quaternion.identity();
  if (Math.abs(this.rotation.y)>1e-6) throw Error("Euler synchronization");
}
function update(event) {
  if (event.time !== 0 || event.delta !== (first ? 0 : 250)) throw Error("Unexpected timing");
  first = false;
  this.position.x += event.delta / 1000;
}`;
  await page.addInitScript((source) => {
    if (window.top !== window) return;
    localStorage.setItem(
      "fourJS.scene-editor.v1",
      JSON.stringify({
        format: "fourJS.scene-editor",
        version: 2,
        name: "Loop",
        settings: { duration: 0.25, loop: true, cameraId: "lens" },
        items: [
          {
            id: "lens",
            name: "Lens",
            kind: "Perspective Camera",
            position: [0, 1, 6],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            visible: true,
            color: "#ffffff",
            roughness: 0.5,
            metalness: 0.1,
            camera: { fov: 52, near: 0.1, far: 200 },
          },
          {
            kind: "Box",
            id: "box",
            name: "Box",
            visible: true,
            position: [0, 1, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            color: "#8054e8",
            roughness: 0.5,
            metalness: 0.1,
            scripts: [{ name: "Move", source }],
          },
        ],
      }),
    );
  }, source);
  let approvals = 0;
  page.on("dialog", (dialog) => {
    approvals++;
    return dialog.accept();
  });
  await page.goto(site);
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
  const supported = await page.evaluate(
    async () =>
      typeof VideoEncoder !== "undefined" &&
      (
        await VideoEncoder.isConfigSupported({
          codec: "vp8",
          width: 320,
          height: 240,
          framerate: 4,
          bitrate: 2000000,
        })
      ).supported,
  );
  await page.getByRole("button", { name: "Render", exact: true }).click();
  await page.getByRole("menuitem", { name: "Video…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Render video" });
  await dialog.getByLabel("Width", { exact: true }).fill("320");
  await dialog.getByLabel("Height", { exact: true }).fill("240");
  await dialog.getByLabel("Frame rate", { exact: true }).fill("4");
  await dialog.getByLabel("Duration", { exact: true }).fill("0.5");
  await dialog.getByLabel("Quality", { exact: true }).selectOption("2000000");
  const render = dialog.getByRole("button", { name: "Render", exact: true });
  if (!supported) {
    await render.click();
    await expect(dialog.getByRole("status")).toContainText("VP8 WebCodecs");
    return;
  }
  const pending = page.waitForEvent("download", { timeout: 30000 });
  await render.click();
  const download = await pending;
  expect(approvals).toBe(1);
  const data = await readFile(await download.path());
  await expect(dialog).toHaveCount(0);
  expect(download.suggestedFilename()).toMatch(/\.webm$/);
  expect(data.readUInt32BE()).toBe(0x1a45dfa3);
  const decoded = await page.evaluate(async (bytes) => {
    const url = URL.createObjectURL(
      new Blob([Uint8Array.from(bytes)], { type: "video/webm" }),
    );
    try {
      const video = document.createElement("video");
      await new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = () => reject(Error("WebM decode failed."));
        video.src = url;
      });
      return [video.videoWidth, video.videoHeight, video.duration];
    } finally {
      URL.revokeObjectURL(url);
    }
  }, Array.from(data));
  expect(decoded).toEqual([320, 240, 0.5]);
});
