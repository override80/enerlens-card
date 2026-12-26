/**
 * The editor builds a group's form, a sub-group's, and that of an entry
 * (consumer, PV source), only when it is unfolded for the first time (REQ E-3,
 * EL-I2). Tests that read the schema unfold everything first, as someone
 * working through the editor would.
 */

type Field = { name?: string; type?: string; title?: string; schema?: Field[] };
type Form = HTMLElement & { schema: Field[] };

/** Unfolds every group, sub-group and entry once, the way a click announces it. */
export async function unfoldAll(el: HTMLElement & { updateComplete: Promise<unknown> }) {
  // In rounds: a group inside another is only drawn once that one is open.
  const seen = new Set<Element>();
  for (;;) {
    const fresh = [
      ...(el.shadowRoot?.querySelectorAll(".section, .fold, .consumer, .source-entry") ?? []),
    ].filter((panel) => !seen.has(panel));
    if (fresh.length === 0) return;
    for (const panel of fresh) {
      seen.add(panel);
      panel.dispatchEvent(new CustomEvent("expanded-will-change", { detail: { expanded: true } }));
    }
    await el.updateComplete;
  }
}

const isGroup = (node: Element) =>
  node.classList.contains("section") || node.classList.contains("fold");

/** What stands inside an element, forms and groups in the order drawn. */
function inside(node: Element): Field[] {
  return [...node.children].flatMap((child): Field[] => {
    if (child.localName === "ha-form") return (child as Form).schema;
    if (isGroup(child)) return [asGroup(child as HTMLElement)];
    // An entry of a list has forms of its own data, not the editor's fields.
    if (child.classList.contains("source-entry")) return [];
    return inside(child);
  });
}

const asGroup = (panel: HTMLElement): Field => ({
  name: panel.dataset.section,
  type: "expandable",
  title: panel.querySelector('[slot="header"]')?.textContent?.trim(),
  schema: inside(panel),
});

/**
 * The top-level schema as one list, the way it read when ha-form drew the
 * groups itself: plain fields as they are, each group as an expandable around
 * all that is drawn inside it, sub-groups nested.
 */
export function topSchema(el: HTMLElement): Field[] {
  return [...(el.shadowRoot?.children ?? [])].flatMap((child): Field[] => {
    if (child.localName === "ha-form") return (child as Form).schema;
    return isGroup(child) ? [asGroup(child as HTMLElement)] : [];
  });
}
