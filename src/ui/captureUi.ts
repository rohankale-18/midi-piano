import { AudioCapture } from "../audio/audioCapture";

const STORAGE_KEY = "midi-visualizer.audioInput.v1";
/** Names keyboards and line inputs tend to have, best guess first. */
const LIKELY = [/yamaha|steinberg|digital (piano|keyboard)|portable/i, /usb audio|line/i];

export interface CaptureControls {
  readonly capture: AudioCapture;
  /** Opens the chosen input. False means recording should go ahead without it. */
  prepare(): Promise<boolean>;
}

function explain(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError") return "Audio input is blocked. Allow the microphone for this page from the icon in the address bar.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "That audio input isn't connected.";
  if (name === "NotReadableError") return "Another program is using that audio input. Close it and try again.";
  return `Couldn't open the audio input: ${(err as Error).message}`;
}

/** Input picker and level meter in the Sound section. */
export function setupCapture(section: HTMLElement, showToast: (message: string) => void): CaptureControls {
  const capture = new AudioCapture();
  let chosen = "";
  try {
    chosen = localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    // Storage blocked: pick again next time.
  }

  const row = document.createElement("label");
  row.className = "row";
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = "Record sound from";
  const select = document.createElement("select");
  select.id = "audio-input";
  row.append(name, select);
  const meter = document.createElement("meter");
  meter.id = "audio-level";
  meter.min = 0;
  meter.max = 1;
  meter.high = 0.9;
  meter.optimum = 0.4;
  meter.setAttribute("aria-label", "Input level");
  const hint = document.createElement("div");
  hint.className = "take-info";
  hint.id = "audio-hint";
  section.querySelector("summary")!.after(row, meter, hint);

  const permitted = async () => (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === "audioinput" && d.label !== "");

  const describe = () => {
    meter.hidden = !capture.isOpen;
    hint.textContent = capture.isOpen
      ? "Play a loud chord. The bar should move but not reach the end."
      : "Pick your keyboard or a microphone to record its real sound with your notes.";
  };

  const list = async () => {
    const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
      // Windows repeats devices under these two aliases.
      (d) => d.kind === "audioinput" && d.deviceId !== "default" && d.deviceId !== "communications",
    );
    select.replaceChildren(new Option("Off (built-in piano)", ""));
    if (inputs.some((d) => d.label === "")) select.add(new Option("Find audio inputs…", "find"));
    else for (const d of inputs) select.add(new Option(d.label, d.deviceId));
    if (chosen && !inputs.some((d) => d.deviceId === chosen && d.label !== "")) {
      const hidden = inputs.some((d) => d.label === "");
      select.add(new Option(hidden ? "Your saved input" : "Your saved input (not connected)", chosen));
    }
    select.value = chosen;
    return inputs;
  };

  const choose = async (id: string) => {
    chosen = id;
    try {
      if (id) localStorage.setItem(STORAGE_KEY, id);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Still works for this visit.
    }
    if (id) {
      try {
        await capture.open(id);
      } catch (err) {
        showToast(explain(err));
      }
    } else {
      capture.close();
    }
    describe();
  };

  select.addEventListener("change", async () => {
    if (select.value !== "find") {
      await choose(select.value);
      return;
    }
    try {
      // Device names stay hidden until the user has allowed audio input once.
      (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((track) => track.stop());
    } catch (err) {
      showToast(explain(err));
      select.value = chosen;
      return;
    }
    const inputs = await list();
    const guess = LIKELY.map((pattern) => inputs.find((d) => pattern.test(d.label))).find(Boolean);
    if (guess) {
      select.value = guess.deviceId;
      await choose(guess.deviceId);
    } else {
      showToast("Now pick your input from the list.");
    }
  });

  capture.onLost = () => {
    capture.close();
    describe();
    showToast("The audio input was disconnected.");
  };

  let shown = 0;
  const tick = () => {
    requestAnimationFrame(tick);
    if (!capture.isOpen) return;
    // Fast up, slow down, so short notes are still readable.
    shown = Math.max(capture.level(), shown * 0.93);
    meter.value = shown;
  };
  tick();

  describe();
  if (navigator.mediaDevices) {
    navigator.mediaDevices.addEventListener("devicechange", () => void list());
    void list().then(async () => {
      if (chosen && (await permitted())) await choose(chosen);
    });
  } else {
    row.hidden = true;
    hint.textContent = "Recording sound needs localhost or https.";
  }

  return {
    capture,
    async prepare() {
      if (!chosen) return false;
      try {
        await capture.open(chosen);
        describe();
        return true;
      } catch (err) {
        showToast(`${explain(err)} Recording notes only.`);
        return false;
      }
    },
  };
}
