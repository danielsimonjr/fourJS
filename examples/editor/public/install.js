// This separate, deferred script is omitted from exported websites.
if (
  document.currentScript?.dataset.production === "true" &&
  (location.protocol === "https:" || location.protocol === "http:") &&
  !location.pathname.endsWith("/edit.html")
) {
  let offer;
  let registration;
  let unavailable = !window.isSecureContext || !("serviceWorker" in navigator);

  // A failed update leaves the prior active build available. The first install
  // has no active worker until all files have been cached successfully.
  function offlineStatus() {
    if (registration?.active?.state === "activated") return "Available offline";
    if (
      unavailable ||
      (registration &&
        !registration.active &&
        !registration.waiting &&
        !registration.installing)
    )
      return "Offline files unavailable";
    return "Preparing offline files…";
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    if (typeof event.prompt !== "function") return;
    event.preventDefault();
    offer = event;
  });
  window.addEventListener("appinstalled", () => {
    offer = undefined;
  });
  document.addEventListener("fourjs-app-menu", ({ detail }) => {
    const { entries, notify } = detail;
    entries.push([offlineStatus(), () => {}, undefined, true]);
    if (offer && !window.matchMedia("(display-mode: standalone)").matches) {
      entries.push([
        "Install fourJS Editor…",
        async () => {
          const request = offer;
          if (!request) return;
          offer = undefined;
          try {
            await request.prompt();
          } catch {
            notify("The browser could not open the installation prompt.");
          }
        },
      ]);
    }
    if (registration?.waiting) {
      entries.push([
        "Update available",
        () => {
          notify(
            "Save your project and close all editor windows to finish updating.",
          );
        },
      ]);
    }
  });

  // Never force a reload or activate a waiting build over an open project.
  if (!unavailable) {
    const scope = new URL("./", location.href);
    navigator.serviceWorker
      .register(new URL("sw.js", scope), {
        scope: scope.href,
        updateViaCache: "none",
      })
      .then((worker) => {
        registration = worker;
        let checked = 0;
        window.addEventListener("focus", ({ timeStamp }) => {
          if (timeStamp - checked < 60 * 60 * 1000) return;
          checked = timeStamp;
          void worker.update().catch(() => {});
        });
      })
      .catch(() => {
        unavailable = true;
      });
  }
}
