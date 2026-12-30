"use strict";

const {
  app,
  BrowserWindow,
  dialog,
  Menu,
  protocol,
  session,
  shell,
} = require("electron");
const { extname, join } = require("node:path");
const {
  home,
  editorProtocol,
  documentation,
  isLicense,
  exportName,
} = require("./policy.cjs");

const dist = join(__dirname, "dist");
const preferences = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webviewTag: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  navigateOnDragDrop: false,
  spellcheck: false,
};
let editor;

app.enableSandbox();
protocol.registerSchemesAsPrivileged([
  {
    scheme: "fourjs",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function external(url) {
  void shell
    .openExternal(url)
    .catch(() =>
      dialog.showErrorBox(
        "fourJS Editor",
        "Could not open the link in your browser.",
      ),
    );
}

// Only the main process initiates document loads. The editor's opt-in
// script host uses one sandboxed srcdoc frame and a dedicated blob worker.
function protect(window, main) {
  const contents = window.webContents;
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("will-redirect", (event) => event.preventDefault());
  contents.on("will-frame-navigate", (event) => {
    if (main && !event.isMainFrame && event.url === "about:srcdoc") return;
    event.preventDefault();
    if (main && event.isMainFrame && event.url === home)
      external("https://danielsimonjr.com/fourJS/");
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (main) {
      const link = documentation(url);
      if (link) external(link);
      else if (isLicense(url)) {
        const license = new BrowserWindow({
          parent: window,
          width: 800,
          height: 620,
          show: false,
          webPreferences: preferences,
        });
        protect(license, false);
        license.once("ready-to-show", () => license.show());
        void license.loadURL(url).catch(() => license.destroy());
      }
    }
    return { action: "deny" };
  });
}

// Blob downloads are the only write operation requested by the renderer.
// The destination is selected by the user in a native dialog every time.
function save(event, item, source) {
  const name = exportName(item.getURL(), item.getFilename());
  if (!editor || source !== editor.webContents || !name) {
    event.preventDefault();
    return;
  }
  const extension = extname(name).slice(1);
  const path = dialog.showSaveDialogSync(editor, {
    title: "Save fourJS file",
    defaultPath: join(app.getPath("downloads"), name),
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (!path) {
    event.preventDefault();
    return;
  }
  item.setSavePath(path);
  item.once("done", (_event, state) => {
    if (state === "interrupted")
      dialog.showErrorBox(
        "fourJS Editor",
        "The file could not be saved. Check the destination and try again.",
      );
  });
}

function openEditor() {
  if (editor) {
    if (editor.isMinimized()) editor.restore();
    editor.show();
    editor.focus();
    return;
  }
  const win = new BrowserWindow({
    title: "fourJS Editor",
    width: 1440,
    height: 920,
    minWidth: 800,
    minHeight: 560,
    backgroundColor: "#e8e9f1",
    icon: join(dist, "icon-512.png"),
    show: false,
    webPreferences: preferences,
  });
  editor = win;
  protect(win, true);
  win.once("ready-to-show", () => win.show());
  win.once("closed", () => {
    editor = undefined;
    session.defaultSession.flushStorageData();
  });
  void win.loadURL(home).catch(() => {
    if (!win.isDestroyed()) startupError();
  });
}

function startupError() {
  dialog.showErrorBox(
    "fourJS Editor",
    "Could not load the bundled editor. Check your installation and try again.",
  );
  app.quit();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (editor) openEditor();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  void app
    .whenReady()
    .then(() => {
      // Keep macOS text commands without taking the editor's scene shortcuts.
      Menu.setApplicationMenu(
        process.platform === "darwin"
          ? Menu.buildFromTemplate([
              { role: "appMenu" },
              { role: "editMenu" },
              {
                label: "View",
                submenu: [
                  { role: "resetZoom" },
                  { role: "zoomIn" },
                  { role: "zoomOut" },
                  { type: "separator" },
                  { role: "togglefullscreen" },
                ],
              },
              { role: "windowMenu" },
            ])
          : null,
      );

      const local = session.defaultSession;
      local.setPermissionRequestHandler((_contents, _permission, reply) =>
        reply(false),
      );
      local.setPermissionCheckHandler(() => false);
      local.setDevicePermissionHandler(() => false);
      local.webRequest.onBeforeRequest(({ url }, reply) => {
        const allowed =
          url.startsWith(home) ||
          url.startsWith("blob:") ||
          url.startsWith("data:") ||
          url === "about:srcdoc" ||
          url === "about:blank";
        reply({ cancel: !allowed });
      });
      local.on("will-download", save);
      local.protocol.handle("fourjs", editorProtocol(dist));
      openEditor();
      app.on("activate", openEditor);
    })
    .catch(startupError);
}
