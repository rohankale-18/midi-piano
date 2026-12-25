import { CONTROL_SECTIONS, type Control, type Settings } from "../settings";

export function buildControlPanel(
  root: HTMLElement,
  settings: Settings,
  onChange: (key: keyof Settings) => void,
): { sync(): void } {
  const values = settings as unknown as Record<string, unknown>;
  const syncers: (() => void)[] = [];

  const buildRow = (control: Control): HTMLElement => {
    const row = document.createElement("label");
    row.className = `row row-${control.type}`;
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = control.label;
    row.appendChild(name);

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
  }

  const sync = () => syncers.forEach((fn) => fn());
  sync();
  return { sync };
}
