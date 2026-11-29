import type { WebXRDepth } from "fourJS";

/** Two synthetic depth layers backed by a real WebGL unsigned-integer texture and sampler. */
export function createDepthArrayProbe(gl: WebGL2RenderingContext) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage3D(
    gl.TEXTURE_2D_ARRAY,
    0,
    gl.R16UI,
    1,
    1,
    2,
    0,
    gl.RED_INTEGER,
    gl.UNSIGNED_SHORT,
    Uint16Array.of(1000, 2000),
  );
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const program = gl.createProgram();
  const source = [
    [
      gl.VERTEX_SHADER,
      `#version 300 es
    void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0,1);}`,
    ],
    [
      gl.FRAGMENT_SHADER,
      `#version 300 es
    precision highp float;
    uniform highp usampler2DArray depths;
    uniform int layer;
    uniform float scale;
    out vec4 color;
    void main(){float meters=float(texelFetch(depths,ivec3(0,0,layer),0).r)*scale;color=vec4(meters/4.0,0,0,1);}`,
    ],
  ] as const;
  for (const [type, text] of source) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) ?? "depth sampler failed");
  return {
    texture,
    read(depth: WebXRDepth | null) {
      if (depth?.usage !== "gpu-optimized" || depth.imageIndex === null)
        throw new Error("Expected XR depth array layer");
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, 1, 1);
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, depth.texture);
      gl.uniform1i(gl.getUniformLocation(program, "layer"), depth.imageIndex);
      gl.uniform1f(
        gl.getUniformLocation(program, "scale"),
        depth.rawValueToMeters,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const data = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return Array.from(data);
    },
    dispose() {
      gl.deleteProgram(program);
      gl.deleteTexture(texture);
    },
  };
}
