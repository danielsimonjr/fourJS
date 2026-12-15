import { SHADOW_GLSL } from "@fourjs/render-webgl";
import {
  WebGLBackend,
  Renderer,
  Compatibility,
  GLSLNodeBuilder,
  DepthTexture,
  LessEqualCompare,
} from "three/webgpu";

// Exercise the native manual PCF loop and the actual r187 comparison-sampler
// expression against identical depth samples, including ties.
window.shadowCompareProbe = async () => {
  const backend = new WebGLBackend();
  const renderer = new Renderer(backend);
  const depth = new DepthTexture(3, 3);
  depth.compareFunction = LessEqualCompare;
  await renderer.init();
  const gl = backend.getContext();
  const program = gl.createProgram(),
    textures = [];
  try {
    if (
      !renderer.hasCompatibility(Compatibility.TEXTURE_COMPARE) ||
      !backend.hasCompatibility(Compatibility.TEXTURE_COMPARE)
    )
      throw Error("Missing comparison sampling");
    const builder = new GLSLNodeBuilder(null, renderer);
    builder.setShaderStage("fragment");
    const tap = builder.generateTextureCompare(
      depth,
      "referenceMap",
      "uv",
      "receiver",
    );
    function attach(stage, source) {
      const shader = gl.createShader(stage);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attach(
      gl.VERTEX_SHADER,
      `#version 300 es
void main(){gl_Position=vec4(float((gl_VertexID<<1)&2)*2.-1.,float(gl_VertexID&2)*2.-1.,0.,1.);}`,
    );
    attach(
      gl.FRAGMENT_SHADER,
      `#version 300 es
precision highp float;
uniform highp sampler2DShadow referenceMap;
out vec4 color;
${SHADOW_GLSL}
void main(){
 float receiver=float[4](0.125,0.5,0.75,1.0)[int(gl_FragCoord.x)];
 float actual=rawShadowFactor(vec3(0.,0.,receiver*2.-1.),vec3(0.));
 float reference=0.;
 for(int y=0;y<3;y++)for(int x=0;x<3;x++){
   vec2 uv=(vec2(x,y)+0.5)/3.;
   reference+=${tap};
 }
 color=vec4(actual,reference/9.,0.,1.);
}`,
    );
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    for (const unit of [0, 1]) {
      const tex = gl.createTexture();
      textures.push(tex);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.DEPTH_COMPONENT32F,
        3,
        3,
        0,
        gl.DEPTH_COMPONENT,
        gl.FLOAT,
        new Float32Array([
          0.125, 0.25, 0.375, 0.5, 0.5, 0.5, 0.625, 0.75, 0.875,
        ]),
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      if (unit === 1) {
        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_COMPARE_MODE,
          gl.COMPARE_REF_TO_TEXTURE,
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      }
      gl.uniform1i(
        gl.getUniformLocation(
          program,
          unit === 0 ? "shadowMap" : "referenceMap",
        ),
        unit,
      );
    }
    gl.uniform1f(gl.getUniformLocation(program, "shadowTexelSize"), 1 / 3);
    gl.uniformMatrix4fv(
      gl.getUniformLocation(program, "shadowMatrix"),
      false,
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    );
    gl.viewport(0, 0, 4, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.DITHER);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Uint8Array(16);
    gl.readPixels(0, 0, 4, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() !== gl.NO_ERROR)
      throw Error("shadow comparison GL error");
    return [0, 4, 8, 12].map((i) => [pixels[i], pixels[i + 1]]);
  } finally {
    for (const texture of textures) gl.deleteTexture(texture);
    gl.deleteProgram(program);
    depth.dispose();
    renderer.dispose();
  }
};
document.body.dataset.shadowCompare = "ready";
