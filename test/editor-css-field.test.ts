// @vitest-environment happy-dom
/**
 * The text field under "CSS" in the colours (REQ C-1, E-7, P-13). It was Home
 * Assistant's <ha-textfield>, which Home Assistant removed - the row unfolded
 * to nothing (found 25.12.2026). Now a plain <input> of the editor's own, and
 * emptying it to type something new must not take the row away.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { HomeAssistant, RawConfig } from "../src/types";

type Editor = HTMLElement & {
  setConfig: (c: RawConfig) => void;
  hass: HomeAssistant;
  updateComplete: Promise<unknown>;
};

const HASS = {
  states: {},
  locale: { language: "en", number_format: "language" as const },
  language: "en",
  callWS: async () => ({}) as never,
} as unknown as HomeAssistant;

beforeAll(async () => {
  await import("../src/editor");
});

/** Mounted like HA does it: every config-changed comes back through setConfig. */
async function mount(extra: Record<string, unknown> = {}) {
  const el = document.createElement("enerlens-card-editor") as Editor;
  el.hass = HASS;
  const saved: RawConfig[] = [];
  el.setConfig({
    type: "custom:enerlens-card",
    memory_id: "abcdefgh",
    entities: { solar: "sensor.pv", grid: "sensor.grid" },
    ...extra,
  } as RawConfig);
  document.body.appendChild(el);
  await el.updateComplete;
  el.addEventListener("config-changed", (ev) => {
    const { config } = (ev as CustomEvent<{ config: RawConfig }>).detail;
    saved.push(config);
    el.setConfig(config);
  });
  return { el, saved };
}

const row = (el: Editor, id: string) =>
  el.shadowRoot?.querySelector(`.swatch[data-key="${id}"]`)?.closest(".color") as HTMLElement;
const field = (el: Editor, id: string) =>
  row(el, id)?.querySelector(".body input") as HTMLInputElement;

async function type(el: Editor, id: string, text: string) {
  const input = field(el, id);
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await el.updateComplete;
}
/** Leaves the field, as Tab or a tap elsewhere does. */
async function leave(el: Editor, id: string) {
  field(el, id).dispatchEvent(new Event("change", { bubbles: true }));
  await el.updateComplete;
}

const STOPS = [
  { at: 0, color: "#ff0000" },
  { at: 50, color: "#ffaa00" },
  { at: 100, color: "#00ff00" },
];

describe("the CSS field of a colour row", () => {
  it("is a plain input, named after its row, with the default as placeholder", async () => {
    const { el } = await mount();
    const input = field(el, "node:solar");
    expect(input.localName).toBe("input");
    expect(input.type).toBe("text");
    expect(input.getAttribute("aria-label")).toBeTruthy();
    expect(input.placeholder).toContain("var(--");
    // CSS is code: no capital first letter, no corrections, no suggestions.
    expect(input.getAttribute("autocapitalize")).toBe("off");
    expect(input.getAttribute("autocomplete")).toBe("off");
    expect(input.getAttribute("spellcheck")).toBe("false");
    expect(el.shadowRoot?.querySelector("ha-textfield")).toBeNull();
  });

  it("writes what is typed, and an emptied one is the default again", async () => {
    const { el, saved } = await mount();
    await type(el, "node:solar", "var(--warning-color)");
    expect(saved.at(-1)?.colors).toEqual({ solar: "var(--warning-color)" });
    await type(el, "node:solar", "");
    expect(saved.at(-1)?.colors).toBeUndefined();
  });
});

describe("a colour that cannot be empty keeps its row while it is retyped (P-13, C-3)", () => {
  it("the dots' colour: emptied it writes nothing, and typing goes on in the same field", async () => {
    const { el, saved } = await mount({ flow: { dot_color: "#ff00ff" } });
    const input = field(el, "flat:dot_color");
    await type(el, "flat:dot_color", "");
    expect(saved).toHaveLength(0);
    expect(field(el, "flat:dot_color")).toBe(input);
    await type(el, "flat:dot_color", "red");
    expect(saved.at(-1)?.flow).toEqual({ dot_color: "red" });
    expect(field(el, "flat:dot_color")).toBe(input);
  });

  it("left empty, the field shows the colour that still holds", async () => {
    const { el, saved } = await mount({
      flow: { dot_color: "#ff00ff" },
      colors: { soc_stops: STOPS },
    });
    for (const [id, color] of [
      ["flat:dot_color", "#ff00ff"],
      ["stop:1", "#ffaa00"],
    ]) {
      await type(el, id, "");
      expect(field(el, id).value).toBe("");
      await leave(el, id);
      expect(field(el, id).value).toBe(color);
    }
    expect(saved).toHaveLength(0);
  });

  it("deleted character by character and left empty, the colour from before is back", async () => {
    const { el, saved } = await mount({
      flow: { dot_color: "#f0f" },
      colors: { soc_stops: STOPS },
    });
    for (const [id, color] of [
      ["flat:dot_color", "#f0f"],
      ["stop:1", "#ffaa00"],
    ]) {
      field(el, id).dispatchEvent(new Event("focus"));
      // What the field holds is written as it is typed, so "#" was the last (P-13).
      for (let n = color.length - 1; n >= 0; n--) await type(el, id, color.slice(0, n));
      expect(field(el, id).value).toBe("");
      await leave(el, id);
      expect(field(el, id).value).toBe(color);
    }
    expect(saved.at(-1)?.flow).toEqual({ dot_color: "#f0f" });
    expect(saved.at(-1)?.colors).toEqual({ soc_stops: STOPS });
  });

  it("a colour taken with Enter is the one that comes back from then on", async () => {
    const { el, saved } = await mount({ flow: { dot_color: "#f0f" } });
    const id = "flat:dot_color";
    field(el, id).dispatchEvent(new Event("focus"));
    await type(el, id, "red");
    await leave(el, id);
    await type(el, id, "r");
    await type(el, id, "");
    await leave(el, id);
    expect(saved.at(-1)?.flow).toEqual({ dot_color: "red" });
  });

  it("the dots' colour cleared with the button comes back with the tick, like after the tick", async () => {
    const { el, saved } = await mount({ flow: { dot_color: "#bbbbbb" } });
    (row(el, "flat:dot_color").querySelector(".body .reset") as HTMLButtonElement).click();
    await el.updateComplete;
    const tick = [...(el.shadowRoot?.querySelectorAll(".switch input") ?? [])].find(
      (box) => !box.classList.contains("arrow-colors"),
    ) as HTMLInputElement;
    expect(tick.checked).toBe(true);
    tick.checked = false;
    tick.dispatchEvent(new Event("change"));
    expect(saved.at(-1)?.flow).toEqual({ dot_color: "#bbbbbb" });
  });

  it("the dots' reset button still clears the colour, the tick comes back", async () => {
    const { el, saved } = await mount({ flow: { dot_color: "#ff00ff" } });
    (row(el, "flat:dot_color").querySelector(".body .reset") as HTMLButtonElement).click();
    await el.updateComplete;
    expect(saved.at(-1)?.flow).toBeUndefined();
    expect(row(el, "flat:dot_color")).toBeFalsy();
  });

  it("an extra value's text colour may be empty: that is its default", async () => {
    const { el, saved } = await mount({
      nodes: { solar: { label: { entity: "sensor.x" } } },
      colors: { solar_label: "#123456" },
    });
    await type(el, "flat:color_solar_label", "");
    expect(saved.at(-1)?.colors).toBeUndefined();
  });
});
