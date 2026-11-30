import { InspectorSettings } from "fourJS/diagnostics";
import { Settings } from "three/addons/inspector/tabs/Settings.js";
import { getItem } from "three/addons/inspector/Storage.js";

const native = new InspectorSettings(document.querySelector("#native"));
const application = { exposure: 1 };
native.register("Exposure", (panel) =>
  panel.addNumber(
    "Exposure value",
    () => application.exposure,
    (value) => {
      application.exposure = value;
    },
  ),
);
const extension = {
  name: "Exposure",
  url:
    "data:text/javascript," +
    encodeURIComponent(
      "export class Exposure { constructor() { this.input=document.createElement('input');this.input.type='number';this.input.value='1'; this.input.setAttribute('aria-label','Exposure value');this.input.onchange=()=>window.referenceExposure=Number(this.input.value); } }",
    ),
};
const reference = new Settings();
const host = document.querySelector("#reference");
reference.profiler = {
  inspector: {
    addTab(tab) {
      host.append(tab.input);
    },
    removeTab(tab) {
      tab.input.remove();
    },
  },
};
reference._getExtensions = async () => [extension];
host.append(reference.content);
reference.init();
window.settingsState = () => [
  application.exposure,
  window.referenceExposure,
  Object.keys(getItem("settings").activeExtensions ?? {}),
];
window.savedEditor = () => {
  const settings = getItem("settings");
  return [settings.storage, Object.keys(settings.activeExtensions ?? {})];
};
