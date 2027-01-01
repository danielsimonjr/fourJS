import {
  parseOpenTypeTypefaceData,
  type OpenTypeTypefaceData,
} from "@fourjs/text/opentype";
import { FileLoader, Loader } from "../../file-loader.js";
import type { LoadingManager } from "../../loading-manager.js";

/** Loads TrueType/OpenType binary fonts into Three.js typeface.json objects via native `@fourjs/text/opentype`. */
export class TTFLoader extends Loader<OpenTypeTypefaceData> {
  reversed = false;

  constructor(manager?: LoadingManager) {
    super(manager);
  }

  /** Fetches a binary `.ttf`/`.otf` resource and parses it into typeface JSON. */
  override load(
    url: string,
    onLoad?: (font: OpenTypeTypefaceData) => void,
    onProgress?: Parameters<Loader["load"]>[2],
    onError?: (err: unknown) => void,
  ): void {
    const loader = new FileLoader(this.manager);
    loader.setPath(this.path);
    loader.setResponseType("arraybuffer");
    loader.setRequestHeader(this.requestHeader);
    loader.setWithCredentials(this.withCredentials);
    loader.load(
      url,
      (buffer) => {
        try {
          if (!(buffer instanceof ArrayBuffer)) {
            throw new TypeError("TTFLoader expected an ArrayBuffer response.");
          }
          const parsed = this.parse(buffer);
          onLoad?.(parsed);
        } catch (err) {
          if (onError) onError(err);
          else console.error(err);
          this.manager.itemError(url);
        }
      },
      onProgress,
      onError,
    );
  }

  /** Parses TrueType/OpenType font bytes into a Three.js r187 typeface JSON object. */
  parse(arraybuffer: ArrayBuffer | Uint8Array): OpenTypeTypefaceData {
    return parseOpenTypeTypefaceData(arraybuffer, { reversed: this.reversed });
  }
}
