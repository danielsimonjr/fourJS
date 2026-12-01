import type { ParameterElement } from "./inspector-parameters.js";

interface GradeSamples {
  size: number;
  rgb: Float32Array;
}

interface GradeImage {
  data: Uint8ClampedArray;
}

interface GradeCanvas extends ParameterElement {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    createImageData(width: number, height: number): GradeImage;
    putImageData(image: GradeImage, x: number, y: number): void;
  } | null;
  toBlob(callback: (result: Blob | null) => void, format: "image/png"): void;
}

/** Serializes a normalized inspector grading table in Adobe CUBE format. */
export function gradeCube({ size, rgb }: GradeSamples, title: string): string {
  if (/["\r\n]/.test(title))
    throw new RangeError("CUBE titles cannot contain quotes or line breaks.");
  const lines = [`TITLE "${title}"`, `LUT_3D_SIZE ${size}`, ""];
  for (let i = 0; i < rgb.length; i += 3)
    lines.push(
      `${rgb[i].toFixed(6)} ${rgb[i + 1].toFixed(6)} ${rgb[i + 2].toFixed(6)}`,
    );
  return lines.join("\n") + "\n";
}

/** Encodes a horizontal strip of blue slices with green increasing down each slice. */
export async function gradePng(
  { size, rgb }: GradeSamples,
  doc: ParameterElement["ownerDocument"],
): Promise<Blob> {
  const canvas = doc.createElement("canvas") as GradeCanvas;
  const width = size * size;
  canvas.width = width;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("PNG export requires a 2D canvas.");
  const image = context.createImageData(width, size);
  let source = 0;
  for (let blue = 0; blue < size; blue++) {
    for (let green = 0; green < size; green++) {
      let destination = 4 * (green * width + blue * size);
      for (let red = 0; red < size; red++) {
        for (let channel = 0; channel < 3; channel++)
          image.data[destination++] = Math.round(255 * rgb[source++]);
        image.data[destination++] = 255;
      }
    }
  }
  context.putImageData(image, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("The browser could not encode the grading PNG."));
    }, "image/png");
  });
}

/** Downloads an encoded grade in the editor's document. */
export function saveGradeFile(
  doc: ParameterElement["ownerDocument"],
  file: Blob,
  filename: string,
): void {
  const link = doc.createElement("a") as ParameterElement & { click(): void };
  const url = URL.createObjectURL(file);
  try {
    link.setAttribute("download", filename);
    link.setAttribute("href", url);
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}
