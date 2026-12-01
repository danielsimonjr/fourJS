/** r187 NodeLoader assigns Node.uuid, whose base prototype only supplies a getter. */
export function readableNodeTypes(T, records) {
  const constructors = {};
  for (const { type } of records ?? []) {
    constructors[type] ??= class extends T[type] {
      get uuid() {
        return super.uuid;
      }
      set uuid(value) {
        this._uuid = value;
      }
    };
  }
  return constructors;
}
