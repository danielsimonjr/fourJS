import { FourError } from "@fourjs/core";
import { IesProfileBank, type SceneLights } from "@fourjs/render";
import {
  GL,
  SHADOW_TEXTURE_UNIT,
  type WebglContext,
  type GlFramebuffer,
  type GlTexture,
} from "./gl-program.js";
import type { RenderTargetRecord } from "./gl-render-target.js";
import { setGlIes, type GlIesAtlas } from "./gl-ies-registry.js";
import { setGlIesShader } from "./gl-ies-shader.js";

const declaration = "uniform sampler2D shadowMap;";
const signature = "vec3 punctualProfile(";
const sampling = `
float iesValue(int i) {
  int width=textureSize(shadowMap,1).x;
  return texelFetch(shadowMap,ivec2(i%width,i/width),1).r;
}
int iesHeader(int i) { return int(round(iesValue(i)*16777215.0)); }
vec3 cookieRGB(int base,int width,ivec2 pos){
  int k=base+3*(pos.y*width+pos.x);
  return vec3(iesValue(k),iesValue(k+1),iesValue(k+2));
}
vec3 projectorCookie(int slot,vec3 axis,vec3 ray,float mode){
  int k=24+4*slot;
  vec4 t=vec4(iesValue(k),iesValue(k+1),iesValue(k+2),iesValue(k+3));
  vec4 lens=t/(vec4(1)-t);
  float depth=dot(axis,ray);
  if(depth<=lens.z || depth>=lens.w)return vec3(1);
  vec3 right=projectorRight(slot,axis);
  vec2 uv=0.5+0.5*vec2(dot(right,ray)/lens.x,dot(cross(right,axis),ray))*lens.y/depth;
  if(any(lessThanEqual(uv,vec2(0))) || any(greaterThanEqual(uv,vec2(1))))return vec3(1);
  int base=iesHeader(slot*3);ivec2 dims=ivec2(iesHeader(slot*3+1),iesHeader(slot*3+2));
  vec2 texel=uv*vec2(dims);
  if((mode>=12.0 && mode<16.0)||mode==17.0)return cookieRGB(base,dims.x,ivec2(texel));
  vec2 at=texel-0.5;ivec2 lo=ivec2(floor(at)), hi=min(lo+1,dims-1),a=max(lo,0);
  return mix(mix(cookieRGB(base,dims.x,a),cookieRGB(base,dims.x,ivec2(hi.x,a.y)),fract(at.x)),
    mix(cookieRGB(base,dims.x,ivec2(a.x,hi.y)),cookieRGB(base,dims.x,hi),fract(at.x)),fract(at.y));
}
float iesWeight(int slot,vec3 axis,vec3 ray,vec2 roll) {
  int base=iesHeader(slot*3), width=iesHeader(slot*3+1),height=iesHeader(slot*3+2);
  vec3 u=normalize(cross(axis,abs(axis.y)>0.999?vec3(0,0,1):vec3(0,1,0)));
  vec2 plane=vec2(dot(ray,u),dot(ray,cross(u,axis)));
  vec2 xy=vec2(dot(plane,roll),dot(plane,vec2(-roll.y,roll.x))*length(roll));
  float x=acos(clamp(dot(axis,ray),-1.0,1.0))/3.14159265359*float(width-1);
  float y=(dot(xy,xy)>1e-12 ? atan(xy.y,xy.x)/6.28318530718+0.5 : 0.0)*float(height);
  int x0=int(floor(x)),x1=min(x0+1,width-1);
  int row0=base+(int(floor(y))%height)*width,row1=base+((int(floor(y))+1)%height)*width;
  return mix(mix(iesValue(row0+x0),iesValue(row0+x1),fract(x)),
    mix(iesValue(row1+x0),iesValue(row1+x1),fract(x)),fract(y));
}`;
function shader(source: string): string {
  const profile = source.indexOf(signature);
  if (profile < 0) return source;
  const location = source.indexOf(declaration);
  const declaredBefore = location >= 0 && location < profile;
  const prepared = declaredBefore ? source : source.replace(declaration, "");
  return prepared
    .replace(
      "return vec3(attenuation);",
      "return attenuation * (params.w>=8.0 ? projectorCookie(i,axis,-offset,params.w) : vec3(1));",
    )
    .replace(
      signature,
      (declaredBefore ? "" : declaration) + sampling + "\n" + signature,
    )
    .replace(
      "if (params.w > 0.0 && params.w != 2.0) {",
      "if(params.w == 3.0) { attenuation *= iesWeight(i,axis,-l,params.yz); } else if (params.w > 0.0 && params.w != 2.0) {",
    );
}
type BlitContext = WebglContext & {
  blitFramebuffer(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    dx0: number,
    dy0: number,
    dx1: number,
    dy1: number,
    mask: number,
    filter: number,
  ): void;
};
/** Stores full photometric samples in mip one of the shadow sampler. Mip zero preserves scene depth. */
class GlPhotometricAtlas implements GlIesAtlas {
  readonly #gl: WebglContext;
  readonly #bank = new IesProfileBank();
  #texture: GlTexture | null = null;
  #framebuffer: GlFramebuffer | null = null;
  #edge = 0;
  #version = -1;
  constructor(gl: WebglContext) {
    this.#gl = gl;
  }
  bind(
    lights: SceneLights,
    shadow: RenderTargetRecord | null,
    surface: GlFramebuffer | null,
  ): void {
    const gl = this.#gl;
    this.#bank.update(
      lights.iesMaps ?? [],
      lights.projectorMask,
      lights.projectorLenses,
    );
    const edge = Math.max(
      2 ** Math.ceil(Math.log2(Math.ceil(Math.sqrt(this.#bank.data.length)))) *
        2,
      shadow?.width ?? 0,
      shadow?.height ?? 0,
    );
    gl.activeTexture(GL.TEXTURE0 + SHADOW_TEXTURE_UNIT);
    if (edge !== this.#edge) {
      this.dispose();
      this.#texture = gl.createTexture();
      this.#framebuffer = gl.createFramebuffer();
      if (!this.#texture || !this.#framebuffer) {
        this.dispose();
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          "Cannot allocate the IES profile atlas.",
        );
      }
      gl.bindTexture(GL.TEXTURE_2D, this.#texture);
      gl.texImage2D(
        GL.TEXTURE_2D,
        0,
        GL.DEPTH_COMPONENT24,
        edge,
        edge,
        0,
        GL.DEPTH_COMPONENT,
        GL.UNSIGNED_INT,
        null,
      );
      gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, GL.NEAREST);
      gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MAG_FILTER, GL.NEAREST);
      gl.texParameteri(GL.TEXTURE_2D, 0x813d, 1);
      gl.texImage2D(
        GL.TEXTURE_2D,
        1,
        GL.DEPTH_COMPONENT24,
        edge / 2,
        edge / 2,
        0,
        GL.DEPTH_COMPONENT,
        GL.UNSIGNED_INT,
        null,
      );
      this.#edge = edge;
    } else gl.bindTexture(GL.TEXTURE_2D, this.#texture);
    if (this.#bank.version !== this.#version) {
      const data = this.#bank.data,
        side = edge / 2,
        rows = Math.ceil(data.length / side),
        pixels = new Uint32Array(side * rows);
      for (let i = 0; i < data.length; i++)
        pixels[i] = Math.round(
          (i < 24 ? data[i] / 0xffffff : data[i]) * 0xffffffff,
        );
      if (!gl.texSubImage2D)
        throw new FourError(
          "UNSUPPORTED_GPU_FEATURE",
          "IES profile upload requires texSubImage2D.",
        );
      gl.texSubImage2D(
        GL.TEXTURE_2D,
        1,
        0,
        0,
        side,
        rows,
        GL.DEPTH_COMPONENT,
        GL.UNSIGNED_INT,
        pixels,
      );
      this.#version = this.#bank.version;
    }
    if (shadow) {
      const draw = 0x8ca9,
        read = 0x8ca8;
      gl.bindFramebuffer(read, shadow.framebuffer);
      gl.bindFramebuffer(draw, this.#framebuffer);
      gl.framebufferTexture2D(
        draw,
        GL.DEPTH_ATTACHMENT,
        GL.TEXTURE_2D,
        this.#texture,
        0,
      );
      const prev = gl.getParameter(GL.SCISSOR_TEST);
      gl.disable(GL.SCISSOR_TEST);
      try {
        (gl as BlitContext).blitFramebuffer(
          0,
          0,
          shadow.width,
          shadow.height,
          0,
          0,
          edge,
          edge,
          GL.DEPTH_BUFFER_BIT,
          GL.NEAREST,
        );
      } finally {
        if (prev) gl.enable(GL.SCISSOR_TEST);
        gl.bindFramebuffer(GL.FRAMEBUFFER, surface);
      }
    }
  }
  dispose(): void {
    if (this.#texture) this.#gl.deleteTexture(this.#texture);
    if (this.#framebuffer) this.#gl.deleteFramebuffer(this.#framebuffer);
    this.#texture = null;
    this.#framebuffer = null;
    this.#edge = 0;
    this.#version = -1;
  }
}
/** Enables photometric spotlights before WebGL renderer initialization. */
export function registerGlIesLights(): void {
  setGlIesShader(shader);
  setGlIes({ atlas: (gl) => new GlPhotometricAtlas(gl) });
}
