// @vitest-environment happy-dom
/**
 * How the editor is laid out (REQ E-7, approved 26.12.2026): which groups there
 * are, what stands in each, and that no field got lost or stands twice.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { HomeAssistant, RawConfig } from "../src/types";
import { topSchema, unfoldAll } from "./editor-panels";

type Editor = HTMLElement & {
  setConfig: (c: RawConfig) => void;
  hass: HomeAssistant;
  updateComplete: Promise<unknown>;
};
type Field = { name?: string; type?: string; title?: string; schema?: Field[] };
type Form = HTMLElement & {
  data: Record<string, unknown>;
  schema: Field[];
  computeLabel: (f: Field) => string;
  computeHelper: (f: Field) => string;
};
type Panel = HTMLElement & { expanded?: boolean };

const hassIn = (language: string) =>
  ({
    states: {},
    locale: { language, number_format: "language" as const },
    language,
    callWS: async () => ({}) as never,
  }) as unknown as HomeAssistant;

const VALUE = { entity: "sensor.x" };
const NODE = { inside: VALUE, label: VALUE };
const SOURCES = [
  { entity: "sensor.roof", name: "Roof", kwp: 8 },
  { entity: "sensor.balcony", kwp: 0.8 },
];

/** Everything set that makes a field appear. */
const full = (solar: unknown, grid: unknown, battery: unknown, unit: string) =>
  ({
    type: "custom:enerlens-card",
    title: "T",
    memory_id: "abcdefgh",
    entities: {
      solar,
      grid,
      house: "sensor.h",
      battery,
      battery_soc: "sensor.soc",
      grid_status: { entity: "sensor.st", outage: ["off"] },
    },
    consumers: [{ entity: "sensor.c" }],
    nodes: { solar: NODE, grid: NODE, house: NODE, battery: { label: VALUE } },
    list: { solar: true, history: { consumers: true } },
    power: { unit },
    content: { max_width: 900 },
  }) as unknown as RawConfig;
const MANY = full(
  SOURCES,
  { import: "sensor.i", export: "sensor.e" },
  { discharge: "sensor.d", charge: "sensor.l" },
  "kW",
);
const ONE = full("sensor.s", "sensor.g", "sensor.b", "auto");

beforeAll(async () => {
  await import("../src/editor");
});

async function mount(config: RawConfig, language = "de"): Promise<Editor> {
  const el = document.createElement("enerlens-card-editor") as Editor;
  el.hass = hassIn(language);
  el.addEventListener("config-changed", (ev) =>
    el.setConfig((ev as CustomEvent<{ config: RawConfig }>).detail.config),
  );
  el.setConfig(config);
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}
async function open(config: RawConfig, language = "de") {
  const el = await mount(config, language);
  await unfoldAll(el);
  return el;
}

const panel = (el: Editor, name: string) =>
  el.shadowRoot?.querySelector(`[data-section="${name}"]`) as Panel;
const forms = (root: ParentNode | null | undefined) =>
  [...(root?.querySelectorAll("ha-form") ?? [])] as Form[];
const flat = (fields: Field[] = []): string[] =>
  fields.flatMap((f) => (f.schema ? flat(f.schema) : f.name ? [f.name] : []));
/** A group as `{ name: [field, { sub: [...] }] }`, to compare at a glance. */
const tree = (fields: Field[] = []): unknown[] =>
  fields.flatMap((f): unknown[] =>
    f.type === "expandable"
      ? [{ [f.name as string]: tree(f.schema) }]
      : f.schema
        ? tree(f.schema)
        : [f.name],
  );
const group = (el: Editor, name: string) => topSchema(el).find((f) => f.name === name) as Field;

/** What a panel announces when it is clicked open or shut. */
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
const formWith = (root: ParentNode, field: string) =>
  forms(root).find((f) => flat(f.schema).includes(field)) as Form;

describe("the groups and what stands in them (E-7)", () => {
  it("the top level, in German and English", async () => {
    const titles = async (language: string) =>
      [...((await mount(MANY, language)).shadowRoot?.children ?? [])]
        .filter((c) => c.localName === "ha-expansion-panel")
        .map((c) => c.querySelector('[slot="header"]')?.textContent?.trim());
    expect(await titles("de")).toEqual([
      "Basis-Entitäten",
      "Basis-Entitäten: Beschriftung, Icons & Zusatzwerte",
      "Verbraucher",
      "Netzausfall (optional)",
      "Darstellung",
      "Quick-Buttons",
      "Flüsse",
      "Farben",
    ]);
    expect(await titles("en")).toEqual([
      "Main entities",
      "Main entities: labels, icons & extra values",
      "Consumers",
      "Grid outage (optional)",
      "Display",
      "Quick buttons",
      "Flows",
      "Colours",
    ]);
  });

  it("Display: card, lists with a sub-group per list, rings, power figures", async () => {
    const el = await open(MANY);
    expect(tree(group(el, "display").schema)).toEqual([
      {
        display_card: [
          "appearance",
          "content_max_width",
          "content_align",
          "layout",
          "flow_lines",
          "flow_radial",
        ],
      },
      {
        display_lists: [
          "list_always_below",
          "list_arc",
          "min_consumer_w",
          "update_interval_s",
          "list_history_place",
          "list_history_hours",
          {
            display_consumers: [
              "list_enabled",
              "list_consumer_frame",
              "list_history_consumers",
              "max_consumers",
            ],
          },
          {
            display_solar: [
              "list_solar",
              "list_solar_always",
              "list_solar_frame",
              "list_history_solar",
            ],
          },
        ],
      },
      { display_rings: ["ring_enabled", "ring_solar", "ring_animation"] },
      { display_figures: ["power_unit", "power_decimals"] },
    ]);
    const titles = ["card", "lists", "consumers", "solar", "rings", "figures"].map((name) =>
      panel(el, `display_${name}`).querySelector('[slot="header"]')?.textContent?.trim(),
    );
    expect(titles).toEqual([
      "Karte",
      "Listen",
      "Verbraucherliste",
      "PV-Liste",
      "Ringe",
      "Leistungswerte",
    ]);
  });

  it("no empty sub-group: a derived PV has no list", async () => {
    const el = await open({
      type: "custom:enerlens-card",
      entities: { solar: "derived", grid: "sensor.g", house: "sensor.h" },
    } as RawConfig);
    expect(panel(el, "display_solar")).toBeNull();
    expect(panel(el, "display_consumers")).not.toBeNull();
  });

  it("the icon stands with its circle, after the name; the battery's only with one", async () => {
    const el = await open(MANY);
    const nodes = tree(group(el, "nodes").schema) as Record<string, string[]>[];
    for (const node of ["solar", "grid", "house", "battery"]) {
      const fields = nodes.find((n) => typeof n === "object" && `node_${node}` in n)?.[
        `node_${node}`
      ];
      expect(fields?.slice(0, 2)).toEqual([`node_${node}_show_name`, `icon_${node}`]);
    }
    const form = formWith(panel(el, "nodes"), "icon_solar");
    expect(form.computeLabel({ name: "icon_solar" })).toBe("Icon im Kreis");
    expect(panel(el, "icons")).toBeNull();
    const without = await open({
      type: "custom:enerlens-card",
      entities: { solar: "sensor.s", grid: "sensor.g" },
      icons: { battery: "mdi:battery-heart" },
    } as RawConfig);
    expect(flat(topSchema(without))).not.toContain("icon_battery");
    // Kept in the YAML, though no field shows it (Z-10).
    let saved: RawConfig | undefined;
    without.addEventListener("config-changed", (ev) => {
      saved = (ev as CustomEvent<{ config: RawConfig }>).detail.config;
    });
    await set(without, formWith(panel(without, "nodes"), "icon_grid"), { icon_grid: "mdi:x" });
    expect(saved?.icons).toEqual({ battery: "mdi:battery-heart", grid: "mdi:x" });
  });

  it("the rest's name and icon stand with the consumer list where it cannot be shown (L-21)", async () => {
    const el = await open({ ...ONE, consumers: "oops" } as unknown as RawConfig);
    const lists = panel(el, "display_consumers");
    expect(flat(forms(lists).flatMap((f) => f.schema))).toEqual(
      expect.arrayContaining(["rest_label", "icon_rest"]),
    );
    expect(formWith(lists, "icon_rest").computeLabel({ name: "icon_rest" })).toBe("Icon des Rests");
  });

  it("every field there was before is still there - once, the two line fields twice", async () => {
    // What the editor offered before the new layout, read off it on 26.12.2026.
    const node = (q: string, places: string[]) => [
      `node_${q}_show_name`,
      `node_${q}_in_energy`,
      ...places.flatMap((place) =>
        ["entity", place === "inside" ? "position" : "prefix", "decimals", "size", "weight"].map(
          (key) => `node_${q}_${place}_${key}`,
        ),
      ),
    ];
    const BEFORE = [
      "title",
      ..."solar_source solar solar_invert grid_source grid grid_invert grid_import grid_export".split(
        " ",
      ),
      ..."house_source house house_invert battery_source battery battery_invert".split(" "),
      ..."battery_discharge battery_charge battery_soc".split(" "),
      ...node("solar", ["inside", "label"]),
      ...node("grid", ["inside", "label"]),
      ...node("house", ["inside", "label"]),
      ...node("battery", ["label"]),
      ..."node_grid_show_state node_battery_show_state".split(" "),
      ..."grid_status grid_status_outage grid_status_ok".split(" "),
      ..."appearance content_max_width content_align layout flow_lines flow_radial".split(" "),
      ..."list_enabled list_solar list_solar_always list_always_below list_consumer_frame".split(
        " ",
      ),
      ..."list_solar_frame list_arc list_history_consumers list_history_solar".split(" "),
      ..."list_history_place list_history_hours ring_enabled ring_solar ring_animation".split(" "),
      ..."max_consumers min_consumer_w power_unit power_decimals power_digits".split(" "),
      "update_interval_s",
      ..."quick_style modes avg_short_minutes avg_long_minutes expanded_modes".split(" "),
      ..."energy_periods expanded_energy_periods energy_highlight pv_scales".split(" "),
      ..."expanded_pv_scales scope expanded_scope".split(" "),
      ..."min_w peak_w inactive_lines animation design dot_size line_width slow_below_w".split(" "),
      ..."full_speed_w more_dots_above_w max_dots_at_w max_dots slow_s fast_s".split(" "),
      ..."icon_solar icon_grid icon_house icon_battery".split(" "),
    ];
    expect(BEFORE).toHaveLength(new Set(BEFORE).size);
    const found = new Set<string>();
    for (const config of [MANY, ONE]) {
      const names = flat(topSchema(await open(config))).filter((n) => n !== "colors_hint");
      for (const name of names) found.add(name);
      const twice = names.filter((name, i) => names.indexOf(name) !== i);
      expect(twice).toEqual(["flow_lines", "flow_radial"]);
    }
    expect([...found].sort()).toEqual([...BEFORE].sort());
  });
});

describe("the lines' form, shown at the flows as well (E-7)", () => {
  it("a sub-group of its own, saying that they are the same settings", async () => {
    const el = await open(MANY);
    const course = panel(el, "flow_course");
    expect(course.querySelector('[slot="header"]')?.textContent?.trim()).toBe("Linienverlauf");
    expect(course.querySelector(".section-description")?.textContent).toContain("Darstellung");
    expect(flat(forms(course).flatMap((f) => f.schema))).toEqual(["flow_lines", "flow_radial"]);
  });

  it("changed in one place it shows in the other, and is one value in the YAML", async () => {
    const el = await open(ONE);
    let saved: RawConfig | undefined;
    el.addEventListener("config-changed", (ev) => {
      saved = (ev as CustomEvent<{ config: RawConfig }>).detail.config;
    });
    const course = formWith(panel(el, "flow_course"), "flow_lines");
    const card = formWith(panel(el, "display_card"), "flow_lines");
    await set(el, course, { flow_lines: "straight" });
    expect(card.data.flow_lines).toBe("straight");
    expect(saved?.flow).toEqual({ lines: "straight" });
    await set(el, card, { flow_radial: false });
    expect(course.data.flow_radial).toBe(false);
    expect(saved?.flow).toEqual({ lines: "straight", radial: false });
  });
});

describe("a sub-group builds when it is first unfolded, and stays as it is left (E-3)", () => {
  it("a group opened builds none of its sub-groups", async () => {
    const el = await mount(MANY);
    for (const name of ["entities", "nodes", "display", "flow"])
      await toggle(el, panel(el, name), true);
    // The hint about the colours stands below the sub-groups, a line of text.
    const built = (name: string) => flat(forms(panel(el, name)).flatMap((f) => f.schema));
    expect(built("entities")).toEqual(["colors_hint"]);
    expect(built("nodes")).toEqual(["colors_hint"]);
    expect(built("display")).toEqual([]);
    expect(built("flow")).not.toContain("slow_s");
    expect(el.shadowRoot?.querySelectorAll(".source-entry")).toHaveLength(0);
    await toggle(el, panel(el, "display_lists"), true);
    expect(built("display")).toContain("list_arc");
    expect(built("display")).not.toContain("list_enabled");
  });

  it("is closed at first; opened, it stays open through typing and a YAML edit", async () => {
    const el = await mount(MANY);
    await toggle(el, panel(el, "display"), true);
    const rings = panel(el, "display_rings");
    expect(rings.expanded).toBe(false);
    await toggle(el, rings, true);
    const form = forms(rings)[0];
    await set(el, form, { ring_enabled: false });
    expect(panel(el, "display_rings")).toBe(rings);
    expect(rings.expanded).toBe(true);
    el.setConfig({ ...MANY, title: "Outside" } as RawConfig);
    await el.updateComplete;
    expect(panel(el, "display_rings").expanded).toBe(true);
    expect(forms(rings)[0]).toBe(form);
  });

  it("folded again it keeps its form, and what is half typed in it", async () => {
    const el = await mount(MANY);
    await toggle(el, panel(el, "display"), true);
    const rings = panel(el, "display_rings");
    await toggle(el, rings, true);
    const form = forms(rings)[0];
    await toggle(el, rings, false);
    expect(forms(rings)[0]).toBe(form);
    await toggle(el, panel(el, "display"), false);
    expect(forms(panel(el, "display_rings"))[0]).toBe(form);
  });

  it("folding a sub-group leaves the groups around it open", async () => {
    const el = await mount(MANY);
    await toggle(el, panel(el, "display"), true);
    await toggle(el, panel(el, "display_lists"), true);
    await toggle(el, panel(el, "display_consumers"), true);
    await toggle(el, panel(el, "display_consumers"), false);
    expect(panel(el, "display").expanded).toBe(true);
    expect(panel(el, "display_lists").expanded).toBe(true);
  });

  it("a sub-group that comes or goes leaves the others' forms alone", async () => {
    const el = await open(ONE);
    const forms3 = () =>
      ["display_card", "display_rings", "display_figures"].map((n) => forms(panel(el, n))[0]);
    const before = forms3();
    await set(el, formWith(panel(el, "entities_solar"), "solar_source"), {
      solar_source: "derived",
    });
    expect(panel(el, "display_solar")).toBeNull();
    expect(forms3()).toEqual(before);
    forms3().forEach((f, i) => expect(f).toBe(before[i]));
  });

  it("a red note stands right under its field, inside a sub-group too (E-1)", async () => {
    const el = await open({ ...ONE, max_consumers: 0 } as RawConfig);
    const note = panel(el, "display_consumers").querySelector(".field-note") as HTMLElement;
    expect(note).not.toBeNull();
    const above = note.previousElementSibling as Form;
    expect(flat(above.schema).at(-1)).toBe("max_consumers");
  });

  it("headings go down one level with each group", async () => {
    const el = await open(MANY);
    const level = (name: string) =>
      panel(el, name).querySelector('[slot="header"]')?.getAttribute("aria-level");
    expect(["display", "display_lists", "display_solar"].map(level)).toEqual(["3", "4", "5"]);
  });
});

describe("which entities to choose, said under the choice (E-7, EM-3)", () => {
  const help = async (config: RawConfig, q: string, language = "de") => {
    const el = await open(config, language);
    const form = formWith(panel(el, `entities_${q}`), `${q}_source`);
    return form.computeHelper({ name: `${q}_source` });
  };

  it("grid and battery with one entity: two are to be taken where they exist", async () => {
    expect(await help(ONE, "grid")).toContain("unbedingt „Zwei Entitäten“ wählen");
    expect(await help(ONE, "battery")).toContain("unbedingt „Zwei Entitäten“ wählen");
    expect(await help(ONE, "grid", "en")).toContain("“Two entities”");
    expect(await help(ONE, "solar")).toBe("");
    expect(await help(MANY, "grid")).toBe("");
    expect(await help(MANY, "battery")).toBe("");
  });

  it("derived: no energy mode, for the grid and the battery", async () => {
    const derived = {
      type: "custom:enerlens-card",
      entities: { solar: "sensor.s", grid: "derived", house: "sensor.h" },
    } as RawConfig;
    expect(await help(derived, "grid")).toContain("Energie-Modus (kWh) ist dann nicht verfügbar");
    const house = { ...derived, entities: { solar: "sensor.s", grid: "sensor.g" } } as RawConfig;
    expect(await help(house, "house")).not.toContain("Energie-Modus");
  });

  it("recommended stands first, where a narrow screen does not cut it off", async () => {
    const el = await open(ONE);
    const form = formWith(panel(el, "entities_grid"), "grid_source");
    const select = form.schema.find((f) => f.name === "grid_source") as unknown as {
      selector: { select: { options: { value: string; label: string }[] } };
    };
    const split = select.selector.select.options.find((o) => o.value === "split");
    expect(split?.label).toBe("Zwei Entitäten – empfohlen (Bezug / Einspeisung)");
  });
});
