/**
 * Finished videos live in the browser's private file system, one per take.
 * They can be hundreds of megabytes, which rules out keeping them in memory.
 */
async function folder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle("videos", { create: true });
}

const fileName = (takeId: number) => `take-${takeId}.mp4`;

/** Nothing replaces the previous video until the stream is closed. */
export async function createVideoFile(takeId: number): Promise<FileSystemWritableFileStream> {
  const handle = await (await folder()).getFileHandle(fileName(takeId), { create: true });
  return handle.createWritable();
}

export async function readVideo(takeId: number): Promise<File | null> {
  try {
    const file = await (await (await folder()).getFileHandle(fileName(takeId))).getFile();
    return file.size > 0 ? new File([file], file.name, { type: "video/mp4" }) : null;
  } catch {
    return null;
  }
}

export async function deleteVideo(takeId: number): Promise<void> {
  try {
    await (await folder()).removeEntry(fileName(takeId));
  } catch {
    // Never made, or already gone.
  }
}
