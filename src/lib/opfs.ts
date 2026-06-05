/**
 * Thin wrapper around the Origin Private File System API.
 * Books are stored as {id}.epub files in the OPFS root.
 *
 * Falls back gracefully: if OPFS is unavailable (very old browser),
 * callers receive a clear error rather than a silent failure.
 */

export async function getOpfsRoot(): Promise<FileSystemDirectoryHandle> {
  if (!("storage" in navigator) || !("getDirectory" in navigator.storage)) {
    throw new Error("Origin Private File System is not supported in this browser.");
  }
  return navigator.storage.getDirectory();
}

export async function writeEpub(id: string, file: File): Promise<void> {
  const root = await getOpfsRoot();
  const handle = await root.getFileHandle(`${id}.epub`, { create: true });
  const writable = await handle.createWritable();
  // Stream the file in chunks — never loads the whole thing into RAM
  await file.stream().pipeTo(writable);
}

export async function readEpub(id: string): Promise<File> {
  const root = await getOpfsRoot();
  const handle = await root.getFileHandle(`${id}.epub`);
  return handle.getFile();
}

export async function deleteEpub(id: string): Promise<void> {
  const root = await getOpfsRoot();
  try {
    await root.removeEntry(`${id}.epub`);
  } catch {
    // Already gone — not an error
  }
}

export function supportsOpfs(): boolean {
  return "storage" in navigator && "getDirectory" in navigator.storage;
}
