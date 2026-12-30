/** Dimensions and fixed-rate silent video settings. */
export interface VideoOptions {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  duration: number;
}

function bytes(value: number, length = 1) {
  while (value >= 256 ** length) length++;
  const data = new Uint8Array(length);
  for (let i = length - 1; i >= 0; i--) {
    data[i] = value % 256;
    value = Math.floor(value / 256);
  }
  return data;
}

// EBML element sizes reserve the all-ones payload for an unknown length.
function element(id: number, ...parts: BlobPart[]) {
  const body = new Blob(parts);
  let length = 1;
  while (body.size >= 2 ** (7 * length) - 1) length++;
  return new Blob([
    bytes(id),
    bytes(2 ** (7 * length) + body.size, length),
    body,
  ]);
}

function number(id: number, value: number) {
  return element(id, bytes(value));
}

interface Cluster {
  start: number;
  blocks: Blob[];
}

// WebM with a single VP8 track. Timestamps use milliseconds, independent of
// the time the machine took to render each frame. Each keyframe starts a cluster.
function mux(
  { width, height, fps }: VideoOptions,
  frames: number,
  clusters: Cluster[],
) {
  const header = element(
    0x1a45dfa3,
    number(0x4286, 1),
    number(0x42f7, 1),
    number(0x42f2, 4),
    number(0x42f3, 8),
    element(0x4282, "webm"),
    number(0x4287, 2),
    number(0x4285, 2),
  );
  const duration = new ArrayBuffer(8);
  new DataView(duration).setFloat64(0, (frames * 1000) / fps);
  const info = element(
    0x1549a966,
    number(0x2ad7b1, 1000000),
    element(0x4489, duration),
    element(0x4d80, "fourJS"),
    element(0x5741, "fourJS"),
  );
  const track = element(
    0xae,
    number(0xd7, 1),
    number(0x73c5, 1),
    number(0x83, 1),
    number(0x9c, 0),
    element(0x86, "V_VP8"),
    number(0x23e383, Math.round(1e9 / fps)),
    element(0xe0, number(0xb0, width), number(0xba, height)),
  );
  const tracks = element(0x1654ae6b, track);
  const cues: Blob[] = [];
  let offset = info.size + tracks.size;
  const media = clusters.map(({ start, blocks }) => {
    cues.push(
      element(
        0xbb,
        number(0xb3, start),
        element(0xb7, number(0xf7, 1), number(0xf1, offset)),
      ),
    );
    const cluster = element(0x1f43b675, number(0xe7, start), ...blocks);
    offset += cluster.size;
    return cluster;
  });
  const segment = element(
    0x18538067,
    info,
    tracks,
    ...media,
    element(0x1c53bb6b, ...cues),
  );
  return new Blob([header, segment], { type: "video/webm" });
}

/** Duration and frame count of the encoded clip, shared by the dialog and muxer. */
export function videoTiming(duration: number, fps: number) {
  // Inputs have tenth-second precision. 8.3 * 30, for example, rounds just
  // above 249 in binary floating point and must not append frame 250.
  const frames = Math.ceil(duration * fps - 1e-9);
  return { frames, seconds: frames / fps };
}

/** Encode every rendered frame at its authored time with a bounded encoder queue. */
export async function renderWebM(
  options: VideoOptions,
  signal: AbortSignal,
  draw: (
    time: number,
    encode: (canvas: HTMLCanvasElement) => void,
  ) => Promise<void>,
  progress: (done: number, total: number) => void,
): Promise<Blob> {
  const { width, height, fps, bitrate, duration } = options;
  const { frames: total, seconds } = videoTiming(duration, fps);
  const limit = 128 * 1024 * 1024;
  if (total > 18000 || (bitrate * seconds) / 8 > limit)
    throw Error(
      "Shorten the clip or reduce quality. The maximum is 18,000 frames and 128 MiB.",
    );
  const config = { codec: "vp8", width, height, framerate: fps, bitrate };
  if (
    typeof VideoEncoder === "undefined" ||
    !(await VideoEncoder.isConfigSupported(config)).supported
  )
    throw Error(
      "WebM export needs a browser with VP8 WebCodecs support on HTTPS or localhost.",
    );
  let failure: Error | undefined;
  let encoded = 0;
  let size = 0;
  const clusters: Cluster[] = [];
  const encoder = new VideoEncoder({
    error(error) {
      failure = error;
    },
    output(chunk) {
      if (failure) return;
      size += chunk.byteLength;
      if (size > limit) {
        failure = Error("Video exceeds 128 MiB. Reduce quality or duration.");
        return;
      }
      const key = chunk.type === "key";
      const time = Math.round(chunk.timestamp / 1000);
      if (key) clusters.push({ start: time, blocks: [] });
      const cluster = clusters.at(-1);
      if (!cluster || time < cluster.start || time - cluster.start > 32767) {
        failure = Error("The video encoder produced invalid frame timing.");
        return;
      }
      const payload = new Uint8Array(chunk.byteLength);
      chunk.copyTo(payload);
      cluster.blocks.push(
        element(
          0xa3,
          bytes(0x81),
          bytes(time - cluster.start, 2),
          bytes(key ? 0x80 : 0),
          payload,
        ),
      );
      encoded++;
    },
  });
  const close = () => {
    if (encoder.state !== "closed") encoder.close();
  };
  signal.addEventListener("abort", close, { once: true });
  try {
    encoder.configure(config);
    for (let i = 0; i < total; i++) {
      signal.throwIfAborted();
      if (failure) throw failure;
      await draw(i / fps, (canvas) => {
        const frame = new VideoFrame(canvas, {
          timestamp: Math.round((i * 1e6) / fps),
          duration: Math.round(1e6 / fps),
        });
        try {
          encoder.encode(frame, { keyFrame: i % fps === 0 });
        } finally {
          frame.close();
        }
      });
      if (encoder.encodeQueueSize >= 6) await encoder.flush();
      progress(i + 1, total);
      // Give the browser a chance to paint progress and dispatch Cancel.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
    await encoder.flush();
    if (failure) throw failure;
    if (encoded !== total)
      throw Error("The encoder dropped frames. Try a smaller resolution.");
    return mux(options, encoded, clusters);
  } finally {
    signal.removeEventListener("abort", close);
    close();
  }
}
