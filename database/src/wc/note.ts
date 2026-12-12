/**
 * Notes in <db-diagram>: how a note looks in its tooltip, and the modal dialog a note is written in.
 * A note is { type, note } (Note in ./schema.ts), one for a table and one for each column.
 *
 *   defaultRenderNote(note, box)     fills the tooltip of a note: the type, a line, the text. The default of the
 *                                    property renderNote of the diagram, the one place to change that look
 *   createNoteDialog()               the dialog: a <popover-modal> (./popover/modal.js, the modal of the popover
 *                                    skills) with a dropdown of types, a textarea growing with its text, Cancel
 *                                    and Save. Returns { element, open(subject, note, onSave) }
 */

import { h } from "./dom.ts";
import { watchTextareaAutoResizeIn } from "./textarea/textareaResize.ts";
import "./popover/modal.js";
import type { ModalElement } from "./popover/modal.js";
import { NOTE_TYPES } from "./schema.ts";
import type { Note } from "./schema.ts";

export function defaultRenderNote(note: Note, box: HTMLElement) {
  box.replaceChildren(h("div", { class: "dbd-note-view" }, note.type, h("hr"), note.note));
}

export function createNoteDialog() {
  // called with the note to keep, null: no note (the text was left empty)
  let onSave: (note: Note | null) => void = () => {};

  const select = h("select");
  // The textarea grows with its text: the textarea-resize skill (./textarea/). It needs an id which is unique
  // in its tree: the shadow root of the diagram, where this is the only such textarea.
  const textarea = h("textarea", { rows: 4, autofocus: true, "data-textareaautoresize": "dbd-note" });

  const save = () => {
    const text = textarea.value.trim();
    element.close();
    onSave(text ? { type: select.value, note: text } : null);
  };

  const form = h(
    "div",
    { class: "dbd-note-form" },
    h("label", null, h("span", null, "Type"), select),
    h("label", null, h("span", null, "Note"), textarea),
  );
  form.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
  });

  const element = h(
    "popover-modal" as "div",
    { class: "dbd-note-dialog", width: "520px", animation: "fade" },
    form,
    h("button", { type: "button", slot: "footer", class: "dbd-note-cancel", onclick: () => element.close() }, "Cancel"),
    h("button", { type: "button", slot: "footer", class: "dbd-note-save", onclick: save }, "Save"),
  ) as unknown as ModalElement;

  const open = (subject: string, note: Note | undefined, save: (note: Note | null) => void) => {
    onSave = save;
    element.setAttribute("header", `Note of ${subject}`);
    // a type from outside of the list (a file written by hand) stays selectable: saving doesn't change it silently
    const current = note?.type ?? NOTE_TYPES[0];
    const types = (NOTE_TYPES as readonly string[]).includes(current) ? NOTE_TYPES : [...NOTE_TYPES, current];
    select.replaceChildren(...types.map((type) => h("option", { value: type }, type)));
    select.value = current;
    textarea.value = note?.note ?? "";
    element.show();
    // after the modal did its own moving of the focus (to itself, it can't see into the shadow root it is in)
    setTimeout(() => textarea.focus(), 50);
  };

  // the skill watches document, which doesn't see into a shadow root: this tells it to watch that root too.
  // Returns the function stopping it
  const watch = (root: ShadowRoot) => watchTextareaAutoResizeIn(root);

  return { element, open, watch };
}
