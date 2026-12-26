// @vitest-environment happy-dom
/**
 * The PV sources as entries inside "Main entities" -> "PV" (REQ PV-9, E-7,
 * since 26.12.2026): what opens and closes them, their sign and colour, and
 * YAML the editor cannot read (issue #19).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SOLAR_PALETTE, normalizeConfig } from "../src/config";
import type { HomeAssistant, RawConfig } from "../src/types";
import { unfoldAll } from "./editor-panels";

type Editor = HTMLElement & {
  setConfig: (c: RawConfig) => void;
  hass: HomeAssistant;
  updateComplete: Promise<unknown>;
};
type Field = { name?: string; schema?: Field[] };
type Form = HTMLElement & { data: Record<string, unknown>; schema: Field[] };
type Panel = HTMLElement & { expanded?: boolean };

const HASS = {
  states: { "sensor.shed": { attributes: { friendly_name: "Shed roof" } } },
  locale: { language: "en", number_format: "language" as const },
  language: "en",
  callWS: async () => ({}) as never,
} as unknown as HomeAssistant;

const A = { entity: "sensor.a", name: "A", kwp: 8 };
const B = { entity: "sensor.b", name: "B", kwp: 2 };
const C = { entity: "sensor.shed" };

beforeAll(async () => {
  await import("../src/editor");
});

const config = (solar: unknown, more: Record<string, unknown> = {}) =>
  ({
    type: "custom:enerlens-card",
    memory_id: "abcdefgh",
    entities: { solar, grid: "sensor.grid", house: "sensor.house" },
    ...more,
  }) as unknown as RawConfig;

/** Mounted like HA does it, with "Main entities" and "PV" unfolded. */
async function mount(solar: unknown, more: Record<string, unknown> = {}) {
  const el = document.createElement("enerlens-card-editor") as Editor;
  el.hass = HASS;
  const saved: RawConfig[] = [];
  el.addEventListener("config-changed", (ev) => {
    const next = (ev as CustomEvent<{ config: RawConfig }>).detail.config;
    saved.push(next);
    // Whatever it writes, the card takes (E-1).
    expect(() => normalizeConfig(next)).not.toThrow();
    el.setConfig(next);
  });
  el.setConfig(config(solar, more));
  document.body.appendChild(el);
  await el.updateComplete;
  for (const name of ["entities", "entities_solar"]) await toggle(el, panel(el, name), true);
  return { el, saved, solar: () => saved.at(-1)?.entities?.solar as unknown };
}

const panel = (el: Editor, name: string) =>
  el.shadowRoot?.querySelector(`[data-section="${name}"]`) as Panel;
const entries = (el: Editor) =>
  [...(el.shadowRoot?.querySelectorAll(".source-entry") ?? [])] as Panel[];
const names = (el: Editor) =>
  entries(el).map((e) => e.querySelector(".consumer-name")?.textContent?.trim());
const openOnes = (el: Editor) => names(el).filter((_, i) => entries(el)[i].expanded === true);
const forms = (root: ParentNode) => [...root.querySelectorAll("ha-form")] as Form[];
const row = (el: Editor, id: string) =>
  el.shadowRoot?.querySelector(`.swatch[data-key="${id}"]`)?.closest(".color") as HTMLElement;
const colourRows = (el: Editor) =>
  [...(el.shadowRoot?.querySelectorAll('.swatch[data-key^="source:"]') ?? [])].map((s) =>
    s.closest(".color")?.querySelector(".name")?.textContent?.trim(),
  );

async function toggle(el: Editor, p: Panel, expanded: boolean) {
  p.dispatchEvent(new CustomEvent("expanded-will-change", { detail: { expanded }, bubbles: true }));
  p.expanded = expanded;
  p.dispatchEvent(new CustomEvent("expanded-changed", { detail: { expanded }, bubbles: true }));
  await el.updateComplete;
}
async function set(el: Editor, form: Form, patch: Record<string, unknown>) {
  form.dispatchEvent(
    new CustomEvent("value-changed", { detail: { value: { ...form.data, ...patch } } }),
  );
  await el.updateComplete;
}
const choose = (el: Editor, source: string) =>
  set(el, forms(panel(el, "entities_solar"))[0], { solar_source: source });
async function click(el: Editor, button: Element | null | undefined) {
  (button as HTMLButtonElement).click();
  await el.updateComplete;
}
async function typeColour(el: Editor, id: string, value: string) {
  const input = row(el, id).querySelector(".css-input") as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
}

describe("the sources stand where they are chosen (PV-9, E-7)", () => {
  it("inside PV, one closed entry each, its form built on unfolding", async () => {
    const { el } = await mount([A, B, C]);
    expect(names(el)).toEqual(["A", "B", "Shed roof"]);
    for (const entry of entries(el)) {
      expect(entry.closest('[data-section="entities_solar"]')).not.toBeNull();
      expect(entry.expanded).toBe(false);
      expect(forms(entry)).toHaveLength(0);
    }
    await toggle(el, entries(el)[0], true);
    const fields = forms(entries(el)[0]).flatMap((f) => f.schema.map((x) => x.name));
    expect(fields).toEqual(["entity", "name", "kwp", "icon", "excluded", "invert"]);
    expect(forms(entries(el)[1])).toHaveLength(0);
  });

  it("no group of its own any more, and none for one entity", async () => {
    const { el } = await mount("sensor.pv");
    expect(el.shadowRoot?.querySelector(".sources")).toBeNull();
    expect(el.shadowRoot?.querySelector(".sources-panel")).toBeNull();
  });

  it("says where the colours are", async () => {
    const { el } = await mount([A, B]);
    expect(el.shadowRoot?.querySelector(".sources")?.lastElementChild?.textContent).toContain(
      "Colours",
    );
  });
});

describe("which entries are open (E-3)", () => {
  it("several sources picked: the sensor carried over stays folded, the way on is in sight", async () => {
    const { el } = await mount("sensor.pv");
    await choose(el, "sources");
    expect(entries(el)).toHaveLength(1);
    expect(entries(el)[0].expanded).toBe(false);
    expect(panel(el, "entities_solar").querySelector(".add-consumer")).not.toBeNull();
    expect(panel(el, "entities").expanded).toBe(true);
    expect(panel(el, "entities_solar").expanded).toBe(true);
  });

  it("no sensor to carry: the empty first row is open, ready to be filled in", async () => {
    const { el } = await mount("derived");
    await choose(el, "sources");
    expect(entries(el)[0].expanded).toBe(true);
    expect(forms(entries(el)[0]).length).toBeGreaterThan(0);
  });

  it("a source added is open, and stays so as its entity is chosen and its name typed", async () => {
    const { el, solar } = await mount([A, B]);
    await click(el, el.shadowRoot?.querySelector(".sources .add-consumer"));
    expect(names(el)).toEqual(["A", "B", "New source"]);
    expect(entries(el).map((e) => e.expanded)).toEqual([false, false, true]);
    const [first, second] = forms(entries(el)[2]);
    await set(el, first, { entity: "sensor.new" });
    await set(el, first, { name: "N" });
    await set(el, first, { kwp: 3 });
    // The same forms all along: focus and what is half typed survive (rule 7).
    expect(forms(entries(el)[2])).toEqual([first, second]);
    expect(forms(entries(el)[2])[0]).toBe(first);
    expect(entries(el)[2].expanded).toBe(true);
    expect(solar()).toEqual([A, B, { entity: "sensor.new", name: "N", kwp: 3 }]);
  });

  it("an empty row from the YAML opens nothing, and folds and unfolds like any other", async () => {
    const { el } = await mount([A, { name: "x" }]);
    expect(openOnes(el)).toEqual([]);
    await toggle(el, entries(el)[1], true);
    expect(openOnes(el)).toEqual(["x"]);
    await toggle(el, entries(el)[1], false);
    expect(openOnes(el)).toEqual([]);
  });

  it("folding an entry leaves the groups around it open", async () => {
    const { el } = await mount([A, B]);
    await toggle(el, entries(el)[0], true);
    const form = forms(entries(el)[0])[0];
    await toggle(el, entries(el)[0], false);
    // Folded, it keeps its form, and what is half typed in it.
    expect(form).toBeTruthy();
    expect(forms(entries(el)[0])[0]).toBe(form);
    expect(panel(el, "entities_solar").expanded).toBe(true);
    expect(panel(el, "entities").expanded).toBe(true);
  });

  it("one removed: the others keep their place, their form and their open colour field", async () => {
    const { el, solar } = await mount([A, B, C]);
    await toggle(el, entries(el)[1], true);
    const form = forms(entries(el)[1])[0];
    await click(el, row(el, "source:1").querySelector(".more"));
    await click(el, entries(el)[0].querySelector(".remove"));
    expect(openOnes(el)).toEqual(["B"]);
    expect(forms(entries(el)[0])[0]).toBe(form);
    expect(row(el, "source:0").classList.contains("open")).toBe(true);
    expect(solar()).toEqual([B, C]);
  });

  it("a YAML edit with other sources: nothing of the old ones is left open", async () => {
    const { el } = await mount([A, B]);
    await toggle(el, entries(el)[1], true);
    await click(el, row(el, "source:1").querySelector(".more"));
    await click(el, row(el, "source:1").querySelector(".swatch"));
    expect(el.shadowRoot?.querySelector(".picker")).not.toBeNull();
    el.setConfig(
      config([
        { entity: "sensor.x", name: "X" },
        { entity: "sensor.y", name: "Y" },
      ]),
    );
    await el.updateComplete;
    expect(names(el)).toEqual(["X", "Y"]);
    expect(openOnes(el)).toEqual([]);
    expect(el.shadowRoot?.querySelector(".color.open")).toBeNull();
    expect(el.shadowRoot?.querySelector(".picker")).toBeNull();
    // The groups themselves stay open.
    expect(panel(el, "entities_solar").expanded).toBe(true);
  });

  it("one entity and back again: the rows and their colours are still there", async () => {
    const { el, solar } = await mount([{ ...A, color: "#112233" }, B]);
    await choose(el, "entity");
    expect(entries(el)).toHaveLength(0);
    expect(colourRows(el)).toEqual([]);
    await choose(el, "sources");
    expect(names(el)).toEqual(["A", "B"]);
    expect(solar()).toEqual([{ ...A, color: "#112233" }, B]);
  });
});

describe("the sign of a source (PV-9)", () => {
  it("on writes invert, off takes it away", async () => {
    const { el, solar } = await mount([A, B]);
    await unfoldAll(el);
    const form = () =>
      forms(entries(el)[0]).find((f) => f.schema.some((x) => x.name === "invert")) as Form;
    await set(el, form(), { invert: true });
    expect(solar()).toEqual([{ ...A, invert: true }, B]);
    await set(el, form(), { invert: false });
    expect(solar()).toEqual([A, B]);
  });

  it("a single source without anything else is one entity in YAML, several in the form", async () => {
    const { el, solar } = await mount([{ entity: "sensor.a", invert: true }]);
    await unfoldAll(el);
    const last = forms(entries(el)[0]).at(-1) as Form;
    await set(el, last, { invert: false });
    expect(solar()).toBe("sensor.a");
    expect(names(el)).toEqual(["sensor.a"]);
    await typeColour(el, "source:0", "red");
    expect(solar()).toEqual([{ entity: "sensor.a", color: "red" }]);
    await typeColour(el, "source:0", "");
    expect(solar()).toBe("sensor.a");
    expect(names(el)).toEqual(["sensor.a"]);
  });
});

describe("the peak power's red note (PV-1)", () => {
  it("stands right under the field while the card uses another value", async () => {
    const { el } = await mount([A, B]);
    await unfoldAll(el);
    const [first] = forms(entries(el)[1]);
    expect(entries(el)[1].querySelector(".field-note")).toBeNull();
    await set(el, first, { kwp: 20000 });
    const note = entries(el)[1].querySelector(".field-note");
    expect(note?.textContent).toContain("10000");
    expect(note?.previousElementSibling).toBe(first);
    expect(first.schema.at(-1)?.name).toBe("kwp");
    expect(entries(el)[0].querySelector(".field-note")).toBeNull();
    await set(el, first, { kwp: 2 });
    expect(entries(el)[1].querySelector(".field-note")).toBeNull();
    expect(forms(entries(el)[1])[0]).toBe(first);
  });

  it("stays with its source when an unwritten row stands above it", async () => {
    const { el } = await mount([A, B]);
    await unfoldAll(el);
    await set(el, forms(entries(el)[0])[0], { entity: undefined });
    await set(el, forms(entries(el)[1])[0], { kwp: 20000 });
    expect(entries(el)[0].querySelector(".field-note")).toBeNull();
    expect(entries(el)[1].querySelector(".field-note")).not.toBeNull();
  });
});

describe("the sources' colours, with all the others (PV-9, E-7)", () => {
  it("a section of its own between the nodes and the extra values", async () => {
    const { el } = await mount([A, B, C], { nodes: { solar: { label: { entity: "sensor.x" } } } });
    const headings = [...(el.shadowRoot?.querySelectorAll(".colors > .group") ?? [])].map((g) =>
      g.textContent?.trim(),
    );
    expect(headings.slice(0, 2)).toEqual(["PV sources", "Extra values"]);
    expect(colourRows(el)).toEqual(["A", "B", "Shed roof"]);
  });

  it("only for several sources", async () => {
    expect(colourRows((await mount("sensor.pv")).el)).toEqual([]);
  });

  it("written into its source, emptied it is the orange tone again", async () => {
    const { el, solar } = await mount([A, B]);
    await typeColour(el, "source:1", "#123456");
    expect(solar()).toEqual([A, { ...B, color: "#123456" }]);
    const icon = entries(el)[1].querySelector(".consumer-icon") as HTMLElement;
    expect(icon.getAttribute("style")).toContain("#123456");
    await click(el, row(el, "source:1").querySelector(".body .reset"));
    expect(solar()).toEqual([A, B]);
    expect(row(el, "source:1").querySelector<HTMLInputElement>(".css-input")?.placeholder).toBe(
      SOLAR_PALETTE[1],
    );
  });

  it("a row not there is not made up", async () => {
    const { el, saved } = await mount([A, B]);
    (el as unknown as { _applyColor(id: string, v: string): void })._applyColor("source:7", "red");
    expect(saved).toEqual([]);
  });

  it("the default is the card's: a source without entity takes no tone", async () => {
    const { el, saved } = await mount([A, B, C]);
    await unfoldAll(el);
    await set(el, forms(entries(el)[0])[0], { entity: undefined });
    const shown = ["source:1", "source:2"].map(
      (id) => row(el, id).querySelector<HTMLInputElement>(".css-input")?.placeholder,
    );
    const card = normalizeConfig(saved.at(-1) as RawConfig);
    expect(shown).toEqual(card.solarSources.map((s) => s.color));
    expect(shown).toEqual([SOLAR_PALETTE[0], SOLAR_PALETTE[1]]);
  });

  it("is offered among the colours in use", async () => {
    const { el } = await mount([{ ...A, color: "#123456" }, B]);
    await click(el, row(el, "node:house").querySelector(".swatch"));
    const used = [...(el.shadowRoot?.querySelectorAll(".used .chip") ?? [])].map((c) =>
      c.getAttribute("title"),
    );
    expect(used).toContain("#123456");
    expect(used).toContain(SOLAR_PALETTE[1]);
  });
});

describe("YAML the editor cannot read does not stop it (issue #19)", () => {
  for (const [what, source] of Object.entries({
    "name a number": { entity: "sensor.a", name: 2024 },
    "colour a number": { entity: "sensor.a", color: 5 },
    "icon a number": { entity: "sensor.a", icon: 5 },
    "entity a number": { entity: 5 },
    "a row left empty": null,
    "a row of text": "sensor.a",
    "a row a number": 7,
  })) {
    it(what, async () => {
      const { el } = await mount([source, B]);
      await unfoldAll(el);
      expect(entries(el)).toHaveLength(2);
      expect(el.shadowRoot?.querySelector(".colors")).not.toBeNull();
      expect(names(el)[1]).toBe("B");
    });
  }
});
