import { Rectangle2 } from "@fourjs/math";
import { expect, it, vi } from "vitest";
import { Texture, TextureSliceTarget, type Renderer } from "@fourjs/render";
import {
  WebgpuRenderer,
  copyWebgpuTextureSlice,
  renderWebgpuTextureSlice,
  readWebgpuTextureSlice,
} from "../src/index.js";
import { webgpuTargetResources } from "../src/target-resources.js";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
it("renders native array views and 3D depthSlices, preserves encoded rows and handles unavailable copy operations", async () => {
  const rec = createRecordingGpu(),
    renderer = new WebgpuRenderer();
  const texture = new Texture({
      width: 2,
      height: 2,
      depth: 2,
      dimension: "array",
      colorSpace: "srgb",
    }),
    encoded = new TextureSliceTarget({ texture, layer: 1 });
  const lin = new Texture({
      width: 2,
      height: 2,
      depth: 2,
      dimension: "array",
    }),
    array = new TextureSliceTarget({ texture: lin, layer: 1 });
  const vol = new Texture({
      width: 2,
      height: 2,
      depth: 2,
      dimension: "3d",
      format: "rgba16float",
    }),
    volume = new TextureSliceTarget({ texture: vol, layer: 1, mipLevel: 0 });
  const copy = (target: TextureSliceTarget) =>
    copyWebgpuTextureSlice(renderer, target.surface, target.slice);
  const read = (target: TextureSliceTarget) =>
    readWebgpuTextureSlice(renderer, target.slice);
  expect(() => copy(encoded)).toThrow(/live/);
  await expect(read(encoded)).rejects.toThrow(/live/);
  await withHostGpu(rec.gpu, () => renderer.initialize({ canvas: rec.canvas }));
  const [device, targets, textures] = renderer[webgpuTargetResources]();
  try {
    copy(volume);
    copy(volume);
    copy(array);
    const passes = rec.callsOf("encoder.beginRenderPass");
    expect(
      passes.map(
        (p) =>
          (p.args[0] as { colorAttachments: { depthSlice?: number }[] })
            .colorAttachments[0].depthSlice,
      ),
    ).toEqual([1, 1, undefined]);
    expect((await read(volume)).byteLength).toBe(64);
    expect((await read(array)).byteLength).toBe(16);
    expect(
      (
        await readWebgpuTextureSlice(
          renderer,
          volume.slice,
          new Rectangle2(1, 0, 1, 2),
        )
      ).byteLength,
    ).toBe(32);
    await expect(
      readWebgpuTextureSlice(
        renderer,
        volume.slice,
        new Rectangle2(1, 1, 2, 1),
      ),
    ).rejects.toThrow(RangeError);

    expect(() => copy(encoded)).toThrow(/copies/);
    const cmd = device!.createCommandEncoder();
    const copyRows = vi.fn();
    cmd.copyTextureToTexture = copyRows;
    vi.spyOn(device!, "createCommandEncoder").mockReturnValue(cmd);
    copy(encoded);
    expect(copyRows.mock.calls.map((c) => [c[0].origin, c[1].origin])).toEqual([
      [
        [0, 1, 0],
        [0, 0, 1],
      ],
      [
        [0, 0, 0],
        [0, 1, 1],
      ],
    ]);
    vi.spyOn(textures!, "acquireResource").mockReturnValueOnce(null);
    await expect(read(array)).rejects.toThrow(/texture/);
    vi.spyOn(targets!, "acquire").mockReturnValueOnce(null);
    expect(() => copy(array)).toThrow(/resources/);
    cmd.copyTextureToBuffer = undefined;
    await expect(read(array)).rejects.toThrow(/unavailable/);
    const root = {} as Parameters<Renderer["render"]>[0],
      draw = vi.spyOn(renderer, "render").mockImplementation(() => {});
    renderWebgpuTextureSlice(renderer, root, [], array);
    expect(draw).not.toHaveBeenCalled();
    renderWebgpuTextureSlice(
      renderer,
      root,
      [{} as Parameters<Renderer["render"]>[1][number]],
      array,
    );
    expect(draw).toHaveBeenCalledOnce();
  } finally {
    renderer.dispose();
    [encoded, array, volume].forEach((t) => t.dispose());
    [texture, lin, vol].forEach((t) => t.dispose());
  }
});
