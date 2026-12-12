/**
 * How one row of a table (one column of the database) is rendered in <db-diagram>, and the piece both the row
 * and the table are built of: a text edited in place.
 *
 *   defaultRenderRow(props, row)   the default of the property renderRow, contract: RowRenderer in ./types.ts.
 *                                  Builds the row on the first call, updates what changed on the next ones
 *   rowExtra(row)                  the element inside of the default row where a custom renderer puts its
 *                                  additions (before the pencil of the note)
 *   editable(options)              a text which turns into an input on double click: Enter or leaving commits,
 *                                  Escape cancels. Unchanged values are not committed, empty only with allowEmpty
 */

import { formatDefault, parseDefault } from "./edit.ts";
import { h } from "./dom.ts";
import { icon } from "./icons.ts";
import { setTip, TIPS } from "./tips.ts";
import type { DiagramTypes, RowProps } from "./types.ts";

type EditableOptions = {
  className: string;
  tip: string;
  // shown before the value, not a part of what is edited
  prefix?: string;
  // shown (after the prefix) when the value is empty, so there is something to see and to double click
  placeholder?: string;
  // default: false = an empty text is not committed
  allowEmpty?: boolean;
  onCommit: (value: string) => void;
};

export type Editable = {
  el: HTMLElement;
  // extra: css classes besides className, for a state of the value
  set: (value: string, extra?: string) => void;
};

export function editable(options: EditableOptions): Editable {
  const label = h("span");
  const el = h("span", { class: "dbd-edit" }, label);
  let value = "";

  const show = (extra = "") => {
    label.className = `${options.className}${extra ? ` ${extra}` : ""}`;
    const content = `${options.prefix ?? ""}${value || (options.placeholder ?? "")}`;
    if (label.textContent !== content) label.textContent = content;
  };
  setTip(label, options.tip);

  label.addEventListener("dblclick", () => {
    const input = h("input", { class: `${options.className} dbd-input`, size: Math.max(value.length, 4) });
    input.value = value;
    // closing removes the input, which in some browsers fires blur: only the first call counts
    let closed = false;
    const close = (commit: boolean) => {
      if (closed) return;
      closed = true;
      const next = input.value.trim();
      input.replaceWith(label);
      if (commit && (next || options.allowEmpty) && next !== value) options.onCommit(next);
    };
    input.addEventListener("input", () => (input.size = Math.max(input.value.length, 4)));
    input.addEventListener("blur", () => close(true));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") close(true);
      if (e.key === "Escape") close(false);
    });
    label.replaceWith(input);
    input.focus();
    input.select();
  });

  return {
    el,
    set: (next, extra) => {
      value = next;
      // while it is being edited the label is not in the DOM: it gets the value now and is put back when the
      // input is closed
      show(extra);
    },
  };
}

// the pencil of a note: stays visible when there is a note, its tooltip is the note then
export function noteButton(onClick: () => void) {
  const el = h(
    "button",
    { type: "button", class: "dbd-icon dbd-note-button", "aria-label": TIPS.note },
    icon("pencil"),
  );
  el.addEventListener("click", onClick);
  return el;
}

export function updateNoteButton(el: HTMLElement, note: RowProps["note"]) {
  el.classList.toggle("dbd-on", !!note);
  setTip(el, note ? { note } : TIPS.note);
}

type Parts = {
  // the props of the last call: listeners are added once and read what is current from here
  props: RowProps;
  pk: HTMLElement;
  name: Editable;
  type: Editable;
  fallback: Editable;
  nullable: HTMLElement;
  extra: HTMLElement;
  note: HTMLElement;
};

const built = new WeakMap<HTMLElement, Parts>();

function build(row: HTMLElement, props: RowProps): Parts {
  const parts: Parts = {
    props,
    pk: h("button", { type: "button", class: "dbd-flag" }, "PK"),
    name: editable({
      className: "dbd-column-name",
      tip: TIPS.edit,
      onCommit: (name) => parts.props.onUpdate({ name }),
    }),
    type: editable({
      className: "dbd-column-type",
      tip: TIPS.edit,
      onCommit: (type) => parts.props.onUpdate({ type }),
    }),
    fallback: editable({
      className: "dbd-column-default",
      tip: TIPS.default,
      prefix: "= ",
      placeholder: "default",
      allowEmpty: true,
      onCommit: (text) => parts.props.onUpdate({ default: text === "" ? undefined : parseDefault(text) }),
    }),
    nullable: h("button", { type: "button", class: "dbd-flag" }, "N"),
    extra: h("span", { class: "dbd-extra" }),
    note: noteButton(() => parts.props.onNote()),
  };

  const grip = h("span", { class: "dbd-grip" }, "⋮⋮");
  grip.addEventListener("pointerdown", (e) => parts.props.onStartSort(e));
  setTip(grip, TIPS.grip);

  parts.pk.addEventListener("click", () => {
    parts.props.onUpdate({ primaryKey: parts.props.column.primaryKey ? undefined : true });
  });
  setTip(parts.pk, TIPS.pk);

  parts.nullable.addEventListener("click", () => {
    parts.props.onUpdate({ nullable: parts.props.column.nullable ? undefined : true });
  });

  const remove = h("button", { type: "button", class: "dbd-icon", "aria-label": TIPS.removeColumn }, icon("close"));
  remove.addEventListener("click", () => parts.props.onRemove());
  setTip(remove, TIPS.removeColumn);

  const handle = h("span", { class: "dbd-handle" });
  handle.addEventListener("pointerdown", (e) => parts.props.onStartLink(e));
  setTip(handle, TIPS.link);

  row.replaceChildren(
    grip,
    parts.pk,
    parts.name.el,
    parts.type.el,
    parts.fallback.el,
    parts.nullable,
    parts.extra,
    parts.note,
    remove,
    handle,
  );
  built.set(row, parts);
  return parts;
}

export function defaultRenderRow<T extends DiagramTypes = DiagramTypes>(props: RowProps<T>, row: HTMLElement) {
  // here only keys of the base Column are read and set, the metadata passes through untouched
  const base = props as unknown as RowProps;
  const parts = built.get(row) ?? build(row, base);
  parts.props = base;

  const { column } = base;
  setTip(row, column.comment, { where: "left" });
  parts.pk.classList.toggle("dbd-on", column.primaryKey === true);
  parts.name.set(column.name);
  parts.type.set(column.type);
  parts.fallback.set(formatDefault(column.default), column.default === undefined ? "dbd-unset" : "");
  parts.nullable.classList.toggle("dbd-on", column.nullable === true);
  setTip(parts.nullable, column.nullable ? TIPS.nullable : TIPS.notNull);
  updateNoteButton(parts.note, base.note);
}

// undefined: the row was not rendered by defaultRenderRow
export const rowExtra = (row: HTMLElement) => built.get(row)?.extra;
