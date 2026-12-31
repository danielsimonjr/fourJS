// Keep relative paths separate from display names, scene snapshots and published projects.
const paths = new WeakMap<File, string>();
const maxEntries = 4096;

/** Remember a relative path for a dropped or unzipped file. */
export function located(file: File, path: string) {
  paths.set(file, path);
  return file;
}

/** Obtain the original name for a loose file or its path within a supplied collection. */
export function modelPath(file: File) {
  return paths.get(file) ?? (file.webkitRelativePath || file.name);
}

/** Collections retain directories even when they only contain one top-level file. */
export function inCollection(file: File) {
  return paths.has(file) || !!file.webkitRelativePath;
}

/** Discard hidden files and metadata directories before looking for models or their companions. */
export function visiblePath(path: string) {
  return !path
    .split("/")
    .some((part) => part.startsWith(".") || part === "__MACOSX");
}

/** Bound folder selections before materializing or reading their contents. */
export function folderFiles(files: FileList): File[] {
  if (files.length > maxEntries)
    throw new Error("Choose a smaller folder (up to 4096 entries).");
  const result: File[] = [];
  for (const file of files) {
    if (!file.webkitRelativePath)
      throw new Error("Use Import model to select loose files.");
    if (visiblePath(file.webkitRelativePath)) result.push(file);
    if (result.length > 256)
      throw new Error("Choose a folder with up to 256 files.");
  }
  if (files.length && !result.length)
    throw new Error("The folder contains no visible model files.");
  return result;
}

/** Capture drop handles synchronously, then drain every directory reader in bounded batches. */
export async function droppedFiles(transfer: DataTransfer): Promise<File[]> {
  if (transfer.items.length > maxEntries || transfer.files.length > maxEntries)
    throw new Error("Drop up to 4096 entries.");
  const entries = Array.from(transfer.items)
    .filter((i) => i.kind === "file")
    .map((i) => i.webkitGetAsEntry?.());
  if (!entries.some((entry) => entry?.isDirectory))
    return Array.from(transfer.files);

  const files: File[] = [];
  let visited = 0;
  async function visit(
    entry: FileSystemEntry | null,
    prefix: string,
    depth: number,
  ) {
    if (!entry) throw new Error("Unable to read a dropped file.");
    if (++visited > maxEntries || depth > 64)
      throw new Error("Drop up to 4096 entries and 64 folder levels.");
    if (!visiblePath(entry.name)) return;
    const path = prefix + entry.name;
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject),
        );
        if (!batch.length) return;
        if (visited + batch.length > maxEntries)
          throw new Error("Drop up to 4096 entries.");
        for (const child of batch) await visit(child, path + "/", depth + 1);
      }
    }
    if (!entry.isFile) throw new Error("Unable to read a dropped file.");
    if (files.length >= 256) throw new Error("Drop up to 256 files.");
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    files.push(located(file, path));
  }
  for (const entry of entries) await visit(entry, "", 0);
  if (!files.length)
    throw new Error("The folder contains no visible model files.");
  return files;
}
