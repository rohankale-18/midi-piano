import { HIGHEST_NOTE, LOWEST_NOTE } from "../piano/pianoLayout";
import { CONTROL_SECTIONS, type Control, type Settings } from "../settings";

const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const twoColor = (s: Settings) => s.colorMode === "gradient" || s.colorMode === "split";

/** Controls that only apply in some modes are hidden in the others. */
const SHOWN_WHEN: Partial<Record<keyof Settings, (s: Settings) => boolean>> = {
  colorA: twoColor,
  colorB: twoColor,
  splitNote: (s) => s.colorMode === "split",
  baseHue: (s) => !twoColor(s),
  hueRange: (s) => !twoColor(s) && s.colorMode !== "single",
  saturation: (s) => !twoColor(s),
  lightness: (s) => !twoColor(s),
  innerHighlight: (s) => s.noteMaterial === "outline",
  background: (s) => s.backgroundStyle !== "image",
  background2: (s) => s.backgroundStyle !== "solid" && s.backgroundStyle !== "image",
  imageDim: (s) => s.backgroundStyle === "image",
};

export function buildControlPanel(
  root: HTMLElement,
  settings: Settings,
  notify: (key: keyof Settings) => void,
): { sync(): void; section(title: string): HTMLElement } {
  const values = settings as unknown as Record<string, unknown>;
  const syncers: (() => void)[] = [];
  const sections = new Map<string, HTMLElement>();
  const conditional: (() => void)[] = [];
  const updateVisibility = () => conditional.forEach((fn) => fn());
  const onChange = (key: keyof Settings) => {
    updateVisibility();
    notify(key);
  };

  const buildRow = (control: Control): HTMLElement => {
    const row = document.createElement("label");
    row.className = `row row-${control.type}`;
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = control.label;
    row.appendChild(name);
    const shown = SHOWN_WHEN[control.key];
    if (shown) conditional.push(() => (row.hidden = !shown(settings)));

    switch (control.type) {
      case "range": {
        const slider = document.createElement("input");
        const number = document.createElement("input");
        slider.type = "range";
        number.type = "number";
        for (const input of [slider, number]) {
          input.min = String(control.min);
          input.max = String(control.max);
          input.step = String(control.step);
        }
        const unit = document.createElement("span");
        unit.className = "unit";
        unit.textContent = control.unit?.trim() ?? "";

        const set = (raw: number) => {
          if (Number.isNaN(raw)) return;
          const value = Math.min(control.max, Math.max(control.min, raw));
          values[control.key] = value;
          slider.value = String(value);
          onChange(control.key);
        };
        slider.addEventListener("input", () => {
          set(Number(slider.value));
          number.value = slider.value;
        });
        number.addEventListener("input", () => set(number.valueAsNumber));
        // Once typing is committed, show the clamped value actually in use.
        number.addEventListener("change", () => {
          number.value = String(values[control.key]);
        });
        syncers.push(() => {
          slider.value = number.value = String(values[control.key]);
        });

        const field = document.createElement("span");
        field.className = "field";
        field.append(number, unit);
        row.append(field, slider);
        break;
      }
      case "select": {
        const select = document.createElement("select");
        for (const [value, label] of control.options) {
          const opt = document.createElement("option");
          opt.value = value;
          opt.textContent = label;
          select.appendChild(opt);
        }
        select.addEventListener("change", () => {
          values[control.key] = select.value;
          onChange(control.key);
        });
        syncers.push(() => {
          select.value = String(values[control.key]);
        });
        row.appendChild(select);
        break;
      }
      case "note": {
        const select = document.createElement("select");
        for (let note = LOWEST_NOTE; note <= HIGHEST_NOTE; note++) {
          select.add(new Option(`${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`, String(note)));
        }
        select.addEventListener("change", () => {
          values[control.key] = Number(select.value);
          onChange(control.key);
        });
        syncers.push(() => {
          select.value = String(values[control.key]);
        });
        row.appendChild(select);
        break;
      }
      case "toggle": {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.addEventListener("change", () => {
          values[control.key] = input.checked;
          onChange(control.key);
        });
        syncers.push(() => {
          input.checked = Boolean(values[control.key]);
        });
        row.appendChild(input);
        break;
      }
      case "color": {
        const input = document.createElement("input");
        input.type = "color";
        input.addEventListener("input", () => {
          values[control.key] = input.value;
          onChange(control.key);
        });
        syncers.push(() => {
          input.value = String(values[control.key]);
        });
        row.appendChild(input);
        break;
      }
    }
    return row;
  };

  for (const section of CONTROL_SECTIONS) {
    const details = document.createElement("details");
    details.open = section.open ?? true;
    const summary = document.createElement("summary");
    summary.textContent = section.title;
    details.appendChild(summary);
    for (const control of section.controls) details.appendChild(buildRow(control));
    root.appendChild(details);
    sections.set(section.title, details);
  }

  const sync = () => {
    syncers.forEach((fn) => fn());
    updateVisibility();
  };
  sync();
  return { sync, section: (title) => sections.get(title)! };
}
