import type { AssetLoader } from "@fourjs/assets";

/** Decodes fetched audio with a live or offline Web Audio context using the native asset manager. */
export function createAudioBufferLoader<B>(context: {
  decodeAudioData(data: ArrayBuffer): Promise<B>;
}): AssetLoader<B> {
  return {
    name: "audio-buffer",
    async load(response) {
      const bytes = await response.arrayBuffer();
      // Web Audio detaches its input. Keep the response available to shared asset consumers.
      return context.decodeAudioData(bytes.slice(0));
    },
  };
}
