import { exportVideo, type ExportJob } from "../export/videoExporter";
import { createVideoFile, readVideo } from "../export/videoStore";
import type { Settings } from "../settings";
import type { Recording, VideoInfo } from "../types";
import type { Visualizer } from "../visualizer/visualizer";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

function formatLeft(seconds: number): string {
  const whole = Math.ceil(seconds);
  return whole < 60 ? `${whole} s left` : `${Math.floor(whole / 60)} min ${whole % 60} s left`;
}

function save(file: Blob, take: Recording): void {
  const link = document.createElement("a");
  const url = URL.createObjectURL(file);
  link.href = url;
  link.download = `${take.name.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim()}.mp4`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export interface VideoDialog {
  /** Renders, stores and downloads a take's video. Resolves to null if cancelled or failed. */
  render(take: Recording, captured: ExportJob["captured"]): Promise<VideoInfo | null>;
  watch(take: Recording): Promise<void>;
  download(take: Recording): Promise<void>;
  readonly busy: boolean;
}

export function setupVideoDialog(
  stage: Visualizer,
  settings: Settings,
  getImage: () => ImageBitmap | null,
  showToast: (message: string) => void,
): VideoDialog {
  const dialog = $<HTMLDialogElement>("#video-dialog");
  const title = $<HTMLHeadingElement>("#video-title");
  const view = $<HTMLDivElement>("#video-stage");
  const progress = $<HTMLProgressElement>("#video-progress");
  const status = $<HTMLParagraphElement>("#video-status");
  const saveButton = $<HTMLButtonElement>("#video-save");
  const closeButton = $<HTMLButtonElement>("#video-close");
  /** Videos made while the browser's file storage was unavailable; kept until the tab closes. */
  const inMemory = new Map<number, Blob>();
  let abort: AbortController | null = null;
  let shown: { take: Recording; file: Blob } | null = null;
  let url = "";

  const fileFor = async (take: Recording) => inMemory.get(take.id!) ?? (await readVideo(take.id!));

  const show = (take: Recording, file: Blob, message: string) => {
    shown = { take, file };
    title.textContent = take.name;
    URL.revokeObjectURL(url);
    url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.controls = true;
    video.src = url;
    view.replaceChildren(video);
    progress.hidden = true;
    saveButton.hidden = false;
    closeButton.textContent = "Close";
    status.textContent = message;
    if (!dialog.open) dialog.showModal();
  };

  const close = () => {
    if (abort) abort.abort();
    else dialog.close();
  };
  closeButton.addEventListener("click", close);
  dialog.addEventListener("cancel", (ev) => {
    // Esc shouldn't throw away a render in progress.
    if (abort) ev.preventDefault();
  });
  dialog.addEventListener("close", () => {
    view.replaceChildren();
    URL.revokeObjectURL(url);
    shown = null;
  });
  saveButton.addEventListener("click", () => {
    if (shown) save(shown.file, shown.take);
  });
  window.addEventListener("beforeunload", (ev) => {
    if (abort) ev.preventDefault();
  });

  const render = async (take: Recording, captured: ExportJob["captured"]): Promise<VideoInfo | null> => {
    if (abort) return null;
    abort = new AbortController();
    const canvas = document.createElement("canvas");
    title.textContent = "Making your video";
    view.replaceChildren(canvas);
    progress.hidden = false;
    progress.value = 0;
    saveButton.hidden = true;
    closeButton.textContent = "Cancel";
    status.textContent = "Preparing sound and scene…";
    dialog.showModal();
    // Hand the graphics card over to the export.
    stage.paused = true;

    let writable: FileSystemWritableFileStream | null = null;
    try {
      writable = await createVideoFile(take.id!);
    } catch {
      writable = null;
    }
    const started = performance.now();
    try {
      const result = await exportVideo({
        recording: take,
        settings: { ...settings },
        image: settings.backgroundStyle === "image" ? getImage() : null,
        captured,
        canvas,
        stageWidth: window.innerWidth,
        writable,
        signal: abort.signal,
        onProgress: (done, total) => {
          progress.value = done / total;
          const perFrame = (performance.now() - started) / Math.max(1, done);
          const left = done > 10 ? ` · ${formatLeft(((total - done) * perFrame) / 1000)}` : "";
          status.textContent = `${Math.floor((done / total) * 100)}%${left}`;
        },
      });
      if (result.blob) inMemory.set(take.id!, result.blob);
      else inMemory.delete(take.id!);
      const file = await fileFor(take);
      if (!file) throw new Error("The finished video couldn't be read back from browser storage.");
      save(file, take);
      const size = `${result.width}×${result.height}, ${result.fps} fps, ${(file.size / 1e6).toFixed(1)} MB`;
      const sound = !result.sound ? "no sound" : captured ? "your keyboard's sound" : "built-in piano sound";
      show(take, file, `${size}, ${sound}. Saved to your downloads folder and kept with this take.`);
      return { width: result.width, height: result.height, fps: result.fps, bytes: file.size };
    } catch (err) {
      await writable?.abort().catch(() => {});
      dialog.close();
      if (abort.signal.aborted) showToast("Video cancelled. The take itself is saved.");
      else {
        console.error(err);
        const full = err instanceof DOMException && err.name === "QuotaExceededError";
        showToast(full ? "Not enough browser storage for this video. Delete old takes or lower the resolution." : `Couldn't make the video: ${(err as Error).message}`);
      }
      return null;
    } finally {
      abort = null;
      stage.paused = false;
    }
  };

  const withFile = async (take: Recording, use: (file: Blob) => void) => {
    const file = await fileFor(take);
    if (file) use(file);
    else showToast("That video is no longer in browser storage. Click Make video to create it again.");
  };

  return {
    render,
    watch: (take) => withFile(take, (file) => show(take, file, `${(file.size / 1e6).toFixed(1)} MB`)),
    download: (take) => withFile(take, (file) => save(file, take)),
    get busy() {
      return abort !== null;
    },
  };
}
