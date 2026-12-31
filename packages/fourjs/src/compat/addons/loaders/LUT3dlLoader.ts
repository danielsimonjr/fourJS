import { parse3dlLut } from "@fourjs/assets";
import { ColorTableLoader } from "./color-tables.js";

/** Read a 3dl grading table into a fourJS volume texture. */
export class LUT3dlLoader extends ColorTableLoader {
  protected read(text: string, limit: number) {
    return parse3dlLut(text, limit);
  }
}
