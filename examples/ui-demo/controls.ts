/** A print editor assembled from fourJS widgets and an ordinary canvas. */
import {
  Await,
  Banner,
  Button,
  FloatingWindow,
  Label,
  MessageBoard,
  Modal,
  OptionGroup,
  Panel,
  Slider,
  Tabs,
  TextInput,
  Toggle,
  Tooltip,
  choose,
  mountUI,
} from "fourJS/ui";

const styles = document.createElement("style");
styles.textContent = `
  body { margin: 0; background: #ebece8; color: #202e30; font: 16px system-ui, sans-serif; }
  main { max-width: 1000px; margin: auto; padding: clamp(18px, 5vw, 64px); }
  h1 { margin: 8px 0 28px; letter-spacing: -.05em; font-size: clamp(30px, 5vw, 48px); }
  small { font-size: 11px; letter-spacing: .18em; font-weight: 750; }
  section { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 32px; align-items: start; }
  canvas { width: 100%; display: block; box-shadow: 0 16px 36px #202e3024; }
  aside { min-width: 0; }
  aside [data-four="root"] { border-radius: 16px; padding: 20px; }
  aside [data-four="banner"] { font-size: 17px; font-weight: 650; }
  aside [data-four="button"].primary { color: var(--four-surface); background: var(--four-accent); }
  aside [data-four="button"].primary:hover:enabled { background: var(--four-accent); filter: brightness(.94); }
  aside [data-four="input"][type="range"] { cursor: pointer; padding: 0; }
  aside [data-four="window"] { max-width: calc(100% - 12px); }
  @media (max-width: 760px) { section { grid-template-columns: 1fr; gap: 20px; } }
`;
document.head.appendChild(styles);

const main = document.createElement("main");
const mark = document.createElement("small");
mark.textContent = "FOURJS  /  PRINT STUDIO";
const heading = document.createElement("h1");
heading.textContent = "Orbit";
const stage = document.createElement("section");
const canvas = document.createElement("canvas");
canvas.width = canvas.height = 1200;
canvas.setAttribute("aria-label", "Live print preview");
const host = document.createElement("aside");
stage.append(canvas, host);
main.append(mark, heading, stage);
document.body.append(main);

const colors = new Map([
  ["Pacific", ["#092f3e", "#79e4cc", "#fff3cf"]],
  ["Saffron", ["#3f2446", "#ffad4b", "#fff1df"]],
  ["Cobalt", ["#142561", "#629bff", "#fff7bd"]],
  ["Orchid", ["#342243", "#eb99ff", "#e5ffd8"]],
  ["Forest", ["#123534", "#c8db73", "#f7f4ea"]],
  ["Carmine", ["#992938", "#ff9587", "#fff3d8"]],
]);
let palette = "Pacific";
const root = new Panel({ width: 300, height: 520, interactive: false });
const board = new MessageBoard({ placement: "bottom" });
const title = new TextInput({ label: "Print title", text: "Orbit" });
const density = new Slider({
  label: "Line count",
  min: 8,
  max: 64,
  step: 1,
  value: 36,
});
const caption = new Label({ text: "" });
const fields = new Panel({ interactive: false });
const shape = new OptionGroup({
  options: ["Ring", "Wave", "Fan"],
  selected: "Ring",
  label: "Pattern",
});
const ink = new Toggle({ label: "Reverse ink" });
const swatches = new Button({ label: "Palette · Pacific" });
const tip = new Tooltip({
  target: swatches,
  text: "Filter six color pairs by name",
  delaySeconds: 0.35,
  fadeInSec: 0.15,
});
swatches.on("uiactivate", () => {
  void selectPalette();
});
async function selectPalette() {
  const name = await choose(root, {
    label: "Choose a palette",
    options: Array.from(colors.keys()),
    showTextFilter: true,
    visibleRows: 4,
    clickBackgroundToClose: true,
    blurBackground: true,
  });
  if (name === null) return;
  palette = name;
  swatches.label = "Palette · " + name;
  board.show({ message: name + " applied", durationSec: 3 });
}
fields.add(shape, caption, density, ink, swatches, tip);

const save = new Button({ label: "Save PNG" });
const loading = new Await({
  value: document.fonts.ready,
  loading: "Preparing type…",
  render: () => "1200 × 1200 px · PNG",
  onError: () => "Using system type",
});
const details = new Panel({ interactive: false });
details.add(new Label({ text: "Print title" }), title, loading, save);
const tabs = new Tabs({ contents: { Design: fields, Export: details } });

const confirm = new Modal({
  label: "Save this print?",
  clickBackgroundToClose: true,
  blurBackground: true,
});
const download = new Button({ label: "Download PNG" });
const cancel = new Button({ label: "Cancel" });
confirm.content.add(new Label({ text: "Save this print?" }), download, cancel);
save.on("uiactivate", () => confirm.open());
cancel.on("uiactivate", () => confirm.close());
download.on("uiactivate", () => {
  draw();
  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = "orbit.png";
  link.click();
  confirm.close();
  board.show({ message: "PNG created", durationSec: 3 });
});

const help = new FloatingWindow({
  title: "Studio shortcuts",
  closed: true,
  x: 4,
  y: 40,
  width: 270,
  height: 204,
  minWidth: 190,
  minHeight: 120,
});
help.content.add(
  new Label({
    text: "Use arrows to change a pattern or tab. Drag this title to move the window. Drag an edge to resize. Press Escape to close.",
  }),
);
const shortcuts = new Button({ label: "Shortcuts" });
shortcuts.on("uiactivate", () => help.open());
const banner = new Banner({ content: "Print settings", sticky: true });
root.add(banner, tabs, shortcuts, board, help, confirm);
const view = mountUI(root, host, {
  auto: false,
  decorate(widget, el) {
    if (widget === save || widget === download) {
      el.setAttribute("class", "primary");
    }
  },
});

let previous = "";
function draw() {
  const count = Math.round(density.value);
  const text = title.text || "Untitled";
  const settings = [count, text, palette, shape.selected, ink.checked];
  const token = JSON.stringify(settings);
  if (token === previous) return;
  previous = token;
  caption.text = "Line count · " + String(count);
  heading.textContent = text;
  const [paper, accent, light] = colors.get(palette)!;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = ink.checked ? light : paper;
  ctx.fillRect(0, 0, 1200, 1200);
  ctx.save();
  ctx.translate(600, 530);
  ctx.lineWidth = 4;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    ctx.strokeStyle = i % 5 ? accent : ink.checked ? paper : light;
    const angle = t * Math.PI;
    const wave = shape.selected === "Wave";
    const fan = shape.selected === "Fan";
    const x = wave ? (t - 0.5) * 680 : 0;
    const y = fan ? 160 : wave ? Math.sin(2 * angle) * 150 : 0;
    const a = wave ? 120 : fan ? 320 : 450;
    const b = wave ? 270 : fan ? 95 : 160;
    ctx.beginPath();
    ctx.ellipse(x, y, a, b, wave ? t : angle, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = ink.checked ? paper : light;
  ctx.font = "600 80px system-ui";
  ctx.fillText(text, 72, 1116, 760);
  ctx.font = "500 28px system-ui";
  ctx.fillText(palette.toUpperCase() + "  /  " + String(count), 905, 1110);
}

let last = performance.now();
let request = 0;
function frame(now: number) {
  draw();
  view.update(Math.max(0, now - last) / 1000);
  last = now;
  request = requestAnimationFrame(frame);
}
frame(last);
window.addEventListener("pagehide", (event) => {
  cancelAnimationFrame(request);
  if (!event.persisted) view.dispose();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) frame(performance.now());
});
