/** 3MF implicit-function resource adapted from the Consortium's signed sphere distance example. */
export const implicitNs =
  "http://schemas.3mf.io/3dmanufacturing/implicit/2023/12";
export function implicitResource(prefix = "i", id = 7) {
  const xml = `<i:implicitfunction id="${id}" displayname="Sphere"><i:in><i:vector identifier="coordinates" displayname="Coordinates"/><i:scalar identifier="radius"/></i:in><i:constant identifier="offset" value=".125"><i:out><i:scalar identifier="value"/></i:out></i:constant><i:length identifier="length1"><i:in><i:vectorref identifier="coordinates" ref="inputs.coordinates"/></i:in><i:out><i:scalar identifier="value"/></i:out></i:length><i:subtraction identifier="difference"><i:in><i:scalarref identifier="A" ref="length1.value"/><i:scalarref identifier="B" ref="inputs.radius"/></i:in><i:out><i:scalar identifier="result"/></i:out></i:subtraction><i:out><i:scalarref identifier="distance" ref="difference.result"/></i:out></i:implicitfunction>`;
  return xml.replaceAll("i:", prefix + ":");
}
