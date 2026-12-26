import { expect, it } from "vitest";
import { decodeFloat16 } from "@fourjs/core";
import { createJxlLoader } from "../src/jxl.js";

// Reference fixtures for #1795, generated with FFmpeg 7.1.5 and libjxl 0.11.2.
// Write ramp to ramp.raw and run for D = 0 (modular) and 1 (VarDCT):
// ffmpeg -f rawvideo -pix_fmt rgb24 -s 16x16 -i ramp.raw -c:v libjxl -distance D rampD.jxl
// ffmpeg -i rampD.jxl -pix_fmt rgb24 -f rawvideo refD.raw
const ramp = Uint8Array.from({ length: 16 * 16 * 3 }, (_, i) => {
  const x = Math.floor(i / 3) % 16,
    y = Math.floor(i / 48);
  return 16 + 7 * [2 * x, 2 * y, x + y][i % 3];
});
const modular =
  "/wpDQCQIBAEAiAFLKDJ2sRW+FS6zCicREiSIEOGIRogoGEVAEYiByMiPZ+4rCRoIoLi8GONtBAACCAEEABpCGBhjAf//ITvw/7eVLwA63QBcIR3OpO8rEOxrdK3/a1MKV+U/e5j58VoeTQOyEQ==";
const varDct =
  "/wpDBgATiAIAbAG1nyAAABUqo4wbvJzr+fJDh8W0jesMbbVtYQljs70wSEg4Am9+yaTm8ZS6cNNQlo7l1YFuYmJwLwRAJYkkRJ54n6QLKNa/x+N93enebxO6kFSAAMjOTHWTk6gE";
const lossyRgb =
  "ERQSGhUWJRYcNBYkQhUsUhQ1YBI+bxFGfQ9NjA9UnA5aqwxhuAVmxwNs1Ahy3RF2Fh4YHh4bKiAiOB8oRh8xVR45ZB5Cch1KgBxRjhxXnh5frBxkuxpryRhw1x123yF5GSogIiwjLSwoPCwvSSs3WCtAZitHcytPgCpWjytdnSxjrCxquipwySp21ix73zCAGTkpIjkrMDowPTk2Szk+WTlGZjlOcjhVfzlcjTljnDpqqjpwuTl3xzh91TuD3j6HFUcwIUg0L0g4Pkg/S0dFWUdOZUdVckddfkdjjEhqmklxqkl4uEd+x0iF1EqL3k2QEFY5HVY7LldAPVZGTFZOWFZVZlddcVZkfldsi1dym1h6qViBuFeHx1aO1VmV3luYBGM/GWRCK2RGO2RNSmNUWGRcY2NkcGRsfGRyimV6mWWBqWWIt2OPx2OW1GSc3megAnFGF3FIK3JNO3FTS3JbV3FjZHJrb3JyfHN6inOBmnSJqXKQuXGXx3Cd1nKk3nOoCn9LHYBPL4BTP4BaTH9hWoBqZYFycYF6fYGBi4KJm4KQq4GYun6eyX6l13+r4IGwE45SIo5VM49aQo5gT45oW45wZ495co+AfpCIjJCPnJCYrI+eu42lyoys2I2z4Y+3E5tYI5xcM5tgQ5tnT5tuXJt2Zpt+cZyGfZyOi52Wm52dq5ylupqrypqz15u54Z2+DapgIKpiM6poQqltUKl1W6l8ZqqFcKqMfKuViqucmqylqqqruqmzyai516rB4KzFALhnGLhrL7hvQbh1TrZ7WreEZbeLb7iUeribiLqjmLqrqbmzuLe5yLfB1bnH3rvMAMdxB8dzK8d4PsZ9TsaEWsWLZcaUb8abesejh8iqmMmzp8e6t8bBxsXI1MfP3cnTANZ5BtZ8LNZ/QdWFUdSMXtWUaNWbctWjfNWqitezmda6qdbCuNPIyNPQ1dTW3tfbAOKAFOKCM+KGR+CLV+CTY+CabeCiduCpgeGxjeG5neLBrODIvN7Py93V2d/c4eHg";

// Compare in the reference decoder's clipped 8-bit sRGB output space.
function srgb(value: number) {
  const encoded =
    value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, encoded)) * 255);
}

for (const [mode, encoded, reference, tolerance] of [
  ["modular", modular, ramp, 0],
  ["VarDCT", varDct, Buffer.from(lossyRgb, "base64"), 1],
] as const) {
  it(`matches libjxl on a multi-block ${mode} RGB ramp`, async () => {
    const image = await createJxlLoader({ decoder: "portable" }).load(
      new Response(Uint8Array.from(Buffer.from(encoded, "base64"))),
      "ramp.jxl",
    );
    expect([image.width, image.height]).toEqual([16, 16]);
    const rgba = new Uint16Array(
      image.data.buffer,
      image.data.byteOffset,
      image.data.byteLength / 2,
    );
    let maxError = 0;
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const pixel = ((15 - y) * 16 + x) * 4;
        expect(decodeFloat16(rgba[pixel + 3])).toBe(1);
        for (let c = 0; c < 3; c++) {
          const actual = srgb(decodeFloat16(rgba[pixel + c]));
          const expected = reference[(y * 16 + x) * 3 + c];
          maxError = Math.max(maxError, Math.abs(actual - expected));
        }
      }
    expect(maxError).toBeLessThanOrEqual(tolerance);
  });
}
