import { DataTexture, FloatType, HalfFloatType, RGBAFormat } from "three";
import { EXRExporter } from "three/addons/exporters/EXRExporter.js";
import { EXRLoader } from "three/addons/loaders/EXRLoader.js";
import { expect, it } from "vitest";
import { createExrLoader, exportExr } from "../src/index.js";

it.each(["none", "rle", "zips", "zip", "piz"])(
  "exchanges %s scanlines with the r187 reader and writer",
  async (compression) => {
    const width = 9,
      height = 35;
    const data = Float32Array.from(
      { length: width * height * 4 },
      (_, i) => ((i % 37) - 19) / 2,
    );
    const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);
    const code = ["none", "rle", "zips", "zip", "piz"].indexOf(compression);
    for (const [sampleType, type] of [
      ["half", HalfFloatType],
      ["float", FloatType],
    ]) {
      const native = await exportExr(
        { width, height, data },
        { sampleType, compression },
      );
      expect(new EXRLoader().setDataType(FloatType).parse(native).data).toEqual(
        data,
      );
      const reference = await new EXRExporter().parse(texture, {
        type,
        compression: code,
      });
      const decoded = await createExrLoader().load(
        new Response(reference),
        "frame.exr",
      );
      expect(decoded.data).toEqual(data);
    }
    texture.dispose();
  },
);
