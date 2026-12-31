import { parseCubeLut } from "@fourjs/assets";
import { ColorTableLoader } from "./color-tables.js";

/** Read a Cube grading table into a fourJS volume texture. */
export class LUTCubeLoader extends ColorTableLoader {
  protected read(text: string, limit: number) {
    return parseCubeLut(text, limit);
  }
}
