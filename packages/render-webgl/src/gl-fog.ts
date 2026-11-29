import type {
  GlProgramHandle,
  GlUniformLocation,
  WebglContext,
} from "./gl-program.js";

type ViewFog = { data: Float32Array; revision: number };
const views = new WeakMap<WebglContext, ViewFog>();
const aliases = new WeakMap<WebglContext, WebglContext>();
const programs = new WeakMap<
  GlProgramHandle,
  { location: GlUniformLocation | null; revision: number }
>();

/** The instancing adapter forwards uniform calls to the same real context. */
export function aliasFogContext(
  adapter: WebglContext,
  gl: WebglContext,
): WebglContext {
  aliases.set(adapter, gl);
  return adapter;
}

/** Records the active view's parameters once for all of its color programs. */
export function setGlViewFog(gl: WebglContext, data: Float32Array): void {
  const state = views.get(gl);
  if (state) {
    state.data = data;
    state.revision++;
  } else if (data[1] !== 0) views.set(gl, { data, revision: 1 });
}

/** Binds the color program and uploads the current view on the first use. */
export function useFogProgram(
  gl: WebglContext,
  program: GlProgramHandle,
): void {
  gl.useProgram(program);
  const state = views.get(aliases.get(gl) ?? gl);
  if (!state) return;
  let cache = programs.get(program);
  if (!cache) {
    cache = {
      location: gl.getUniformLocation(program, "sceneFog"),
      revision: 0,
    };
    programs.set(program, cache);
  }
  if (cache.revision !== state.revision && cache.location !== null) {
    gl.uniform4fv(cache.location, state.data);
    cache.revision = state.revision;
  }
}

/** Applies fog after a color program shades its fragment and before blending. */
export function fogFragment(source: string): string {
  return (
    source.replace(
      "void main()",
      "uniform vec4 sceneFog;\nvoid shadeSurface()",
    ) +
    `
void main(){
  shadeSurface();
  if(sceneFog.y < 4096.0) return;
  vec3 fogColor = vec3(mod(sceneFog.x,4096.0),floor(sceneFog.x/4096.0),mod(sceneFog.y,4096.0))/4095.0;
  float d = max(0.0, sceneFog.z * (2.0*gl_FragCoord.z-1.0) / gl_FragCoord.w + sceneFog.w);
  float f = sceneFog.y < 8192.0 ? smoothstep(0.0,1.0,d) : 1.0-exp(-d*d);
  fragColor.rgb = mix(fragColor.rgb,fogColor,f);
}
`
  );
}
