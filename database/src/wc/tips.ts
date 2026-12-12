/**
 * Tooltips of <db-diagram>: the texts used in many places, and how an element gets one.
 *
 *   setTip(button, TIPS.undo);                       a text
 *   setTip(pencil, { note });                        a note, rendered by renderNote of the diagram
 *   setTip(row, column.comment, { where: "left" });  undefined / null / "": no tooltip
 *
 * Never the title attribute. The tooltips are the ones of the popover-vanilla-tooltip skill, used the way the
 * skill says, setTip() only writes its markup:
 *   - a tooltip is <span id popover="hint" data-popover class="top dbd-tip">, placed by ./popover/popover.css
 *   - a <button> points to it with interestfor="id" (native in Chrome / Edge, elsewhere the `interestfor`
 *     polyfill, imported here)
 *   - any other element with popovertarget="id" data-popover-hover, handled by ./popover/popover.ts
 *
 * Texts of TIPS are rendered once per diagram (sharedTips(), ids "tip-<key>") and shared by every element
 * showing them: ids are per shadow root, so they need no prefix. Any other content gets a tooltip of its own,
 * kept inside of the element it belongs to.
 *
 * Shadow DOM: popover.ts of the skill had to be patched to see into a shadow root (see the top of that file),
 * bindTooltips(root) is the call which makes it listen there.
 */

import "interestfor";
import { attr, h } from "./dom.ts";
import { defaultRenderNote } from "./note.ts";
import { bindPopover } from "./popover/popover.ts";
import type { Note } from "./schema.ts";

export const TIPS = {
  undo: "Undo (ctrl / cmd + Z)",
  redo: "Redo (ctrl / cmd + shift + Z)",
  fit: "Align the canvas to the top left corner of all tables",
  zoom: "Reset the zoom",
  dismiss: "Dismiss",
  color: "Color of the table",
  colorNone: "Default color",
  colorAny: "Any color",
  removeTable: "Remove the table",
  removeColumn: "Remove the column",
  pk: "Primary key",
  nullable: "Nullable",
  notNull: "NOT NULL",
  edit: "Double click to edit",
  default:
    'Default value of the column (optional): double click to set or change it.\nLeave it empty for no default. Text goes in quotes: "new". Without quotes 42, true and NULL are a number, a boolean and null',
  link: "Drag onto the column this one references",
  grip: "Drag up or down to change the order of columns",
  note: "Write a note",
  point: "Drag to move. Ctrl / cmd / alt + click or double click to remove",
  straighten: "Remove all points of the line",
  removeRelation: "Remove the relation (Delete)",
  relation: "Drag the line to lead it through a point",
};

export type TipContent = string | { note: Note };

const tip = (id: string, where = "top") =>
  h("span", { id, popover: "hint", "data-popover": "", class: `${where} dbd-tip` });

// text of TIPS -> id of its shared tooltip
const shared = new Map(Object.entries(TIPS).map(([key, text]) => [text, `tip-${key}`]));

// the tooltips of all texts of TIPS, to be put once into the shadow root of a diagram
export const sharedTips = () =>
  Object.entries(TIPS).map(([key, text]) => {
    const el = tip(`tip-${key}`);
    el.textContent = text;
    return el;
  });

// makes [popovertarget][data-popover-hover] of the skill work inside of this shadow root
export const bindTooltips = (root: ShadowRoot) => bindPopover(root);

// tooltips which belong to one element only
const own = new WeakMap<Element, HTMLElement>();
let count = 0;

const isButton = (el: Element) =>
  el instanceof HTMLButtonElement || (el instanceof HTMLAnchorElement && el.hasAttribute("href"));

function point(el: Element, id: string | null) {
  if (isButton(el)) return attr(el, "interestfor", id);
  attr(el, "popovertarget", id);
  attr(el, "data-popover-hover", id === null ? null : "");
}

// the function drawing a note in its tooltip: the one given to the diagram the element is in, or the default
function fillNote(el: Element, note: Note, box: HTMLElement) {
  const root = el.getRootNode();
  const host =
    root instanceof ShadowRoot ? (root.host as { renderNote?: (note: Note, box: HTMLElement) => void }) : null;
  (host?.renderNote ?? defaultRenderNote)(note, box);
}

export function setTip(el: Element, content: TipContent | null | undefined, options: { where?: string } = {}) {
  const sharedId = typeof content === "string" && !options.where ? shared.get(content) : undefined;

  if (!content || sharedId) {
    own.get(el)?.remove();
    own.delete(el);
    return point(el, sharedId ?? null);
  }

  let box = own.get(el);
  if (!box) {
    count += 1;
    box = tip(`tip-own-${count}`);
    own.set(el, box);
  }
  const isNote = typeof content !== "string";
  attr(box, "class", `${options.where ?? "top"} dbd-tip${isNote ? " dbd-tip-note" : ""}`);
  // filled again only when what it shows changed
  const signature = JSON.stringify(content);
  if (box.dataset.shows !== signature) {
    box.dataset.shows = signature;
    if (isNote) fillNote(el, content.note, box);
    else box.textContent = content;
  }
  // inside of the element: it goes away with it, and comes back when the element was filled again
  if (box.parentNode !== el) el.append(box);
  point(el, box.id);
}
