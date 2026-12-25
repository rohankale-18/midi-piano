import { applyLook, BUILT_IN_PRESETS, loadUserPresets, lookOf, saveUserPresets } from "../presets";
import { loadBackgroundImage, saveBackgroundImage } from "../recording/storage";
import { DEFAULT_SETTINGS, type Settings } from "../settings";
import type { Visualizer } from "../visualizer/visualizer";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

/** Preset picker. `refresh` re-checks which preset, if any, matches the current settings. */
export function setupPresets(settings: Settings, onApply: () => void, showToast: (message: string) => void): { refresh(): void } {
  const select = $<HTMLSelectElement>("#preset-select");
  const saveButton = $<HTMLButtonElement>("#preset-save");
  const deleteButton = $<HTMLButtonElement>("#preset-delete");
  const mine = loadUserPresets();

  const find = (id: string) => (id.startsWith("mine:") ? mine[id.slice(5)] : BUILT_IN_PRESETS[id.slice(5)]);

  const matches = (id: string): boolean => {
    const candidate = { ...DEFAULT_SETTINGS };
    applyLook(candidate, find(id));
    const a = lookOf(candidate) as Record<string, unknown>;
    const b = lookOf(settings) as Record<string, unknown>;
    return Object.keys(a).every((key) => a[key] === b[key]);
  };

  const ids = () => [...Object.keys(mine).map((n) => `mine:${n}`), ...Object.keys(BUILT_IN_PRESETS).map((n) => `ours:${n}`)];

  const refresh = () => {
    select.value = ids().find(matches) ?? "";
    deleteButton.disabled = !select.value.startsWith("mine:");
  };

  const rebuild = () => {
    select.replaceChildren();
    const custom = new Option("Custom", "");
    custom.disabled = true;
    select.add(custom);
    const group = (label: string, prefix: string, names: string[]) => {
      if (names.length === 0) return;
      const el = document.createElement("optgroup");
      el.label = label;
      el.append(...names.map((name) => new Option(name, prefix + name)));
      select.append(el);
    };
    group("My presets", "mine:", Object.keys(mine));
    group("Built in", "ours:", Object.keys(BUILT_IN_PRESETS));
    refresh();
  };

  select.addEventListener("change", () => {
    applyLook(settings, find(select.value));
    onApply();
  });

  saveButton.addEventListener("click", () => {
    const name = prompt("Name this look:")?.trim();
    if (!name) return;
    if (name in mine && !confirm(`Replace your preset "${name}"?`)) return;
    mine[name] = lookOf(settings);
    if (!saveUserPresets(mine)) showToast("Browser storage is blocked, so this preset will be lost on refresh.");
    rebuild();
  });

  deleteButton.addEventListener("click", () => {
    const name = select.value.slice(5);
    if (!confirm(`Delete your preset "${name}"?`)) return;
    delete mine[name];
    saveUserPresets(mine);
    rebuild();
  });

  rebuild();
  return { refresh };
}

/** "Your image" background: a file button, remembered between visits. */
export function setupBackgroundImage(
  section: HTMLElement,
  visualizer: Visualizer,
  onChosen: () => void,
  showToast: (message: string) => void,
): { current(): ImageBitmap | null } {
  let bitmap: ImageBitmap | null = null;
  const use = async (blob: Blob) => {
    // WebGL's origin is the bottom-left corner, so decode upside down.
    bitmap = await createImageBitmap(blob, { imageOrientation: "flipY" });
    visualizer.setBackgroundImage(bitmap);
  };

  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.hidden = true;
  const button = document.createElement("button");
  button.className = "full-width";
  button.textContent = "Choose image…";
  button.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      await use(file);
    } catch {
      showToast("That file couldn't be opened as an image.");
      return;
    }
    onChosen();
    saveBackgroundImage(file).catch(() => showToast("The image is in use, but couldn't be saved for next time."));
  });
  section.append(button, input);

  loadBackgroundImage()
    .then((blob) => (blob ? use(blob) : undefined))
    .catch(() => {});
  return { current: () => bitmap };
}
