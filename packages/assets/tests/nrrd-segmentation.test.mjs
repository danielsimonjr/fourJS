import { expect, it } from "vitest";
import {
  createNrrdLoader,
  nrrdVoxelCoordinates,
  nrrdWorldPoint,
  renderNrrdSlice,
  sliceNrrdDisplay,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function encoded({
  space = "left-posterior-superior",
  directions = "(2,0,0) (0,3,0) (0,0,4)",
  samples = Array.from({ length: 24 }, (_, i) => i + 1),
  sizes = "2 3 4",
} = {}) {
  const header = [
    "NRRD0005",
    "type: float",
    "dimension: 3",
    "encoding: ascii",
    "sizes: " + sizes,
    "space: " + space,
    "space directions: " + directions,
    "space origin: (10,20,30)",
    "",
    "",
  ].join("\n");
  return new TextEncoder().encode(header + samples.join(" ")).buffer;
}
it("matches every r187 segmentation display pixel and the physical position of each label", async () => {
  const buffer = encoded();
  const loader = createNrrdLoader();
  loader.setSegmentation(true);
  const volume = await loader.parse(buffer);
  const [segmentation, displayWindow] = [true, [1, 24]]; // three r187
  expect(volume.segmentation).toBe(segmentation);
  expect(volume.displayWindow).toEqual(displayWindow);
  for (const [axis, plane] of ["sagittal", "coronal", "axial"].entries()) {
    for (let index = 0; index < volume.sizes[axis]; index++) {
      const native = sliceNrrdDisplay(volume, plane, index);
      // Size, then the data index and value of each display pixel by row.
      const oracle = recording(`${plane} ${index}`);
      expect([native.width, native.height]).toEqual(oracle.size);
      for (let j = 0; j < native.height; j++)
        for (let i = 0; i < native.width; i++) {
          const pixel = i + j * native.width,
            at = oracle.indices[pixel];
          expect(native.data[pixel]).toBe(oracle.data[pixel]);
          const file = nrrdWorldPoint(
            volume,
            ...nrrdVoxelCoordinates(volume, at),
          );
          expect(
            native.origin.map(
              (v, k) => v + i * native.columnStep[k] + j * native.rowStep[k],
            ),
          ).toEqual([-file[0], -file[1], file[2]]);
        }
    }
  }
  loader.setSegmentation(false);
  const intensity = await loader.parse(buffer);
  expect(intensity.segmentation).toBe(false);
  expect(sliceNrrdDisplay(intensity, "axial", 0).data).not.toEqual(
    sliceNrrdDisplay(volume, "axial", 0).data,
  );
});
it("preserves oblique file-axis label placements and snapshots a pending response's mode", async () => {
  const input = encoded({
    space: "scanner-xyz",
    directions: "(2,1,0) (0,3,1) (0,0,4)",
  });
  let finish;
  const response = new Response(
    new ReadableStream({
      start(controller) {
        finish = () => {
          controller.enqueue(new Uint8Array(input));
          controller.close();
        };
      },
    }),
  );
  const loader = createNrrdLoader({ segmentation: true });
  const pending = loader.load(response, "scan.nrrd");
  loader.setSegmentation(false);
  finish();
  const labels = await pending;
  const native = sliceNrrdDisplay(labels, "axial", 0);
  expect(native.origin).toEqual([10, 26, 32]);
  expect(native.columnStep).toEqual([2, 1, 0]);
  expect(native.rowStep).toEqual([0, -3, -1]);
  expect([...native.data]).toEqual([5, 6, 3, 4, 1, 2]);
  expect(() =>
    sliceNrrdDisplay({ ...labels, segmentation: false }, "axial", 0),
  ).toThrow(/declared/);
  await expect(
    createNrrdLoader({ maximumBytes: 8 }).parse(input),
  ).rejects.toThrow(/maximumBytes/);
});
it("windows relative to the entire volume and handles constant and non-finite voxels", async () => {
  const loader = createNrrdLoader();
  const volume = await loader.parse(
    encoded({ samples: [10, 20, 30, 40], sizes: "2 1 2" }),
  );
  expect([...renderNrrdSlice(volume, 2, 0).data]).toEqual([
    0, 0, 0, 255, 85, 85, 85, 255,
  ]);
  const constant = await loader.parse(
    encoded({ samples: [7, 7], sizes: "2 1 1" }),
  );
  expect([...renderNrrdSlice(constant, 2, 0).data]).toEqual([
    0, 0, 0, 255, 0, 0, 0, 255,
  ]);
  const nonfinite = await loader.parse(
    encoded({ samples: [NaN, Infinity, -Infinity], sizes: "3 1 1" }),
  );
  expect(nonfinite.displayWindow).toEqual([0, 0]);
  expect([...renderNrrdSlice(nonfinite, 2, 0).data]).toEqual([
    0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 255,
  ]);
  expect(
    renderNrrdSlice({ ...volume, displayWindow: undefined }, 2, 1).data[4],
  ).toBe(255);
});

it("preserves units and labels from r187 headers and application key/value metadata", async () => {
  const source = new TextDecoder()
    .decode(encoded())
    .replace(
      "encoding: ascii",
      'encoding: ascii\ncontent: scalar phantom\nlabels: "file x" "file y" "file z"\nunits: "mm" "mm" "mm"\nCaseKey:=Line 1\\nLine 2\\\\path\ncasekey:=separate\ncustom field: value:=detail',
    );
  const bytes = new TextEncoder().encode(
    source.replace("\n\n", "\nNotes:=  keep spacing  \n\n"),
  ).buffer;
  const header = {
    content: "scalar phantom",
    labels: '"file x" "file y" "file z"',
    units: '"mm" "mm" "mm"',
  }; // three r187
  const volume = await createNrrdLoader().parse(bytes);
  for (const field of ["content", "labels", "units"])
    expect(volume.header.get(field)).toBe(header[field]);
  expect(volume.header.get("custom field")).toBe("value:=detail");
  expect(volume.metadata.get("CaseKey")).toBe("Line 1\nLine 2\\path");
  expect(volume.metadata.get("casekey")).toBe("separate");
  expect(volume.metadata.get("Notes")).toBe("  keep spacing  ");
});
