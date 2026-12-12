/**
 * How one table is rendered in <db-diagram>: the header (color, name, note, remove), the rows and the footer.
 *
 *   defaultRenderTable(props, table)   the default of the property renderTable, contract: TableRenderer in
 *                                      ./types.ts. Builds the table on the first call, updates what changed on
 *                                      the next ones. The rows come already rendered: props.rows
 *   tableExtra(table)                  the element inside of the default header where a custom renderer puts
 *                                      its additions (after the name)
 */

import { h } from "./dom.ts";
import { icon } from "./icons.ts";
import { editable, noteButton, updateNoteButton } from "./row.ts";
import type { Editable } from "./row.ts";
import { setTip, TIPS } from "./tips.ts";
import type { DiagramTypes, TableProps } from "./types.ts";

// <input type="color"> takes only #rrggbb, a color of a table can be any css color
const toHex = (color: string | undefined) => {
  if (color && /^#[0-9a-f]{6}$/i.test(color)) return color;
  if (color && /^#[0-9a-f]{3}$/i.test(color)) return `#${[...color.slice(1)].map((c) => c + c).join("")}`;
  return "#2f6fed";
};

type Parts = {
  // the props of the last call: listeners are added once and read what is current from here
  props: TableProps;
  header: HTMLElement;
  name: Editable;
  extra: HTMLElement;
  note: HTMLElement;
  // the color while it is being chosen in the picker of the browser, the schema gets it when the picker is done
  preview: string | null;
};

const built = new WeakMap<HTMLElement, Parts>();

const paint = (table: HTMLElement, parts: Parts) => {
  const color = parts.preview ?? parts.props.table.color;
  if (color) table.style.setProperty("--dbd-table-color", color);
  else table.style.removeProperty("--dbd-table-color");
};

/**
 * The dot in the header and the palette it opens: the default color, the colors other tables use, and any
 * color from the picker of the browser.
 */
function colorPicker(table: HTMLElement, parts: Parts) {
  const dot = h("button", { type: "button", class: "dbd-color-dot", "aria-label": TIPS.color });
  const holder = h("span", { class: "dbd-color" }, dot);
  setTip(dot, TIPS.color);
  let palette: HTMLElement | null = null;

  const close = () => {
    palette?.remove();
    palette = null;
    table.getRootNode().removeEventListener("pointerdown", outside, true);
  };

  // pressing anywhere else closes the palette
  const outside = (e: Event) => {
    if (!(e.target instanceof Node && holder.contains(e.target))) close();
  };

  const pick = (color: string | undefined) => {
    close();
    if (color !== parts.props.table.color) parts.props.onColor(color);
  };

  const swatch = (color: string | undefined, tip: string) => {
    const on = color === parts.props.table.color;
    const button = h("button", {
      type: "button",
      class: `dbd-swatch${color ? "" : " dbd-swatch-none"}${on ? " dbd-on" : ""}`,
      style: color && `background: ${color}`,
      "aria-label": tip,
      onclick: () => pick(color),
    });
    setTip(button, tip);
    return button;
  };

  const open = () => {
    const wheel = h("input", { type: "color" });
    wheel.value = toHex(parts.props.table.color);
    wheel.addEventListener("input", () => {
      parts.preview = wheel.value;
      paint(table, parts);
    });
    // fired once, when the picker of the browser is done
    wheel.addEventListener("change", () => {
      parts.preview = null;
      parts.props.onColor(wheel.value);
    });
    const any = h("label", { class: "dbd-swatch dbd-swatch-wheel" }, wheel);
    setTip(any, TIPS.colorAny);

    palette = h(
      "div",
      { class: "dbd-colors" },
      swatch(undefined, TIPS.colorNone),
      ...parts.props.palette.map((color) => swatch(color, color)),
      any,
    );
    holder.append(palette);
    table.getRootNode().addEventListener("pointerdown", outside, true);
  };

  dot.addEventListener("click", () => (palette ? close() : open()));
  return holder;
}

function build(table: HTMLElement, props: TableProps): Parts {
  const parts: Parts = {
    props,
    header: h("div", { class: "dbd-header", part: "header" }),
    name: editable({ className: "dbd-table-name", tip: TIPS.edit, onCommit: (name) => parts.props.onRename(name) }),
    extra: h("span", { class: "dbd-extra" }),
    note: noteButton(() => parts.props.onNote()),
    preview: null,
  };

  const remove = h("button", { type: "button", class: "dbd-icon", "aria-label": TIPS.removeTable }, icon("close"));
  remove.addEventListener("click", () => parts.props.onRemove());
  setTip(remove, TIPS.removeTable);

  parts.header.append(colorPicker(table, parts), parts.name.el, parts.extra, parts.note, remove);

  const add = h("button", { type: "button" }, icon("plus"), "column");
  add.addEventListener("click", () => parts.props.onAddColumn());

  table.replaceChildren(parts.header, props.rows, h("div", { class: "dbd-footer" }, add));
  built.set(table, parts);
  return parts;
}

export function defaultRenderTable<T extends DiagramTypes = DiagramTypes>(props: TableProps<T>, table: HTMLElement) {
  // here only keys of the base Table are read and set, the metadata passes through untouched
  const base = props as unknown as TableProps;
  const parts = built.get(table) ?? build(table, base);
  parts.props = base;

  setTip(parts.header, base.table.comment, { where: "top-left" });
  parts.name.set(base.table.name);
  updateNoteButton(parts.note, base.note);
  paint(table, parts);
}

// undefined: the table was not rendered by defaultRenderTable
export const tableExtra = (table: HTMLElement) => built.get(table)?.extra;
