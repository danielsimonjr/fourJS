import { AssetManager } from "@fourjs/assets";
import { createCubeTextureLoader } from "fourJS";
import { CubeTextureLoader } from "three";

async function probe() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2;
  const context = canvas.getContext("2d")!;
  const urls = Array.from({ length: 6 }, (_, face) => {
    const image = context.createImageData(2, 2);
    for (let pixel = 0; pixel < 4; pixel++)
      image.data.set([face * 32, pixel * 48, face + pixel, 255], 4 * pixel);
    context.putImageData(image, 0, 0);
    return canvas.toDataURL();
  });
  function pixels(image: CanvasImageSource) {
    context.drawImage(image, 0, 0);
    return new Uint8Array(context.getImageData(0, 0, 2, 2).data);
  }
  const manager = new AssetManager({ fetch: globalThis.fetch });
  const load = createCubeTextureLoader({
    format: "rgba8",
    async decode(data) {
      const bitmap = await createImageBitmap(new Blob([data]));
      try {
        return {
          width: bitmap.width,
          height: bitmap.height,
          data: pixels(bitmap),
        };
      } finally {
        bitmap.close();
      }
    },
  });
  try {
    const reference = await new CubeTextureLoader().loadAsync(urls);
    try {
      const native = await load(manager, urls);
      try {
        return {
          native: Array.from(native.data!),
          reference: reference.images.map((image) =>
            Array.from(pixels(image as HTMLImageElement)),
          ),
        };
      } finally {
        native.dispose();
      }
    } finally {
      reference.dispose();
    }
  } finally {
    manager.dispose();
  }
}
declare global {
  interface Window {
    cubeUrlProbe: typeof probe;
  }
}
window.cubeUrlProbe = probe;
document.body.dataset.cubeUrl = "ready";
