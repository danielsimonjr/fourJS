import { traceImage, type TraceJob } from "./path-tracer.js";
self.onmessage = (event: MessageEvent<TraceJob>) => {
  try {
    const pixels = traceImage(event.data, (rows) => self.postMessage({ rows }));
    self.postMessage({ pixels }, { transfer: [pixels.buffer] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
