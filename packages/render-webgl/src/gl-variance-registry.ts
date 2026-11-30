/** Receiver source transform installed by the optional variance shadow filter. */
interface FilterContext {
  getUniformLocation(program: object, name: string): object | null;
  uniform3fv(location: object, data: Float32Array): void;
}
export let varianceReceiver:
  | {
      shader(source: string): string;
      bind(gl: FilterContext, program: object): (filter?: Float32Array) => void;
    }
  | undefined;
/** Installs variance filtering before native shaded programs are compiled. */
export function setVarianceReceiver(
  transform: NonNullable<typeof varianceReceiver>,
): void {
  varianceReceiver = transform;
}
