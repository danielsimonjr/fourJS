import type { WebXRMediaBinding, WebXRMediaShape } from "fourJS";

/** Sends an actual video element through the XR binding and samples its stereo frame in a simulated compositor. */
export async function mediaVideoProbe() {
  const source = document.createElement("canvas");
  source.width = 32;
  source.height = 16;
  const sourceContext = source.getContext("2d")!;
  function paint() {
    sourceContext.fillStyle = "#ff0000";
    sourceContext.fillRect(0, 0, 16, 16);
    sourceContext.fillStyle = "#00ff00";
    sourceContext.fillRect(16, 0, 16, 16);
  }
  paint();
  const stream = source.captureStream(8),
    video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  const interval = setInterval(paint, 100);
  try {
    await video.play();
  } catch (error) {
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
    throw error;
  } finally {
    clearInterval(interval);
  }
  const stage = document.createElement("canvas");
  stage.width = 32;
  stage.height = 16;
  const context = stage.getContext("2d", { willReadFrequently: true })!;
  let read: (() => number[][]) | undefined;
  const binding: WebXRMediaBinding = {
    createQuadLayer(element, init) {
      if (!(element instanceof HTMLVideoElement))
        throw new Error("Expected a real HTMLVideoElement");
      if (!("layout" in init) || init.layout !== "stereo-left-right")
        throw new Error("Unexpected media layout");
      read = () => {
        context.drawImage(element, 0, 0, 32, 16);
        const order =
          "invertStereo" in init && init.invertStereo ? [24, 8] : [8, 24];
        return order.map((x) =>
          Array.from(context.getImageData(x, 8, 1, 1).data).map((v) =>
            v > 128 ? 255 : 0,
          ),
        );
      };
      return {
        needsRedraw: false,
        destroy() {
          read = undefined;
        },
      };
    },
  };
  const request: WebXRMediaShape = {
    video,
    init: { kind: "quad", layout: "stereo-left-right", invertStereo: true },
  };
  return {
    request,
    binding,
    pixels() {
      if (!read) throw new Error("Missing presented video layer");
      return read();
    },
    dispose() {
      video.pause();
      for (const track of stream.getTracks()) track.stop();
      video.srcObject = null;
    },
  };
}
