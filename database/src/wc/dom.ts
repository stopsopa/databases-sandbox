/**
 * The few helpers <db-diagram> builds and updates its DOM with (no framework, no dependencies).
 *
 *   h("button", { class: "x", type: "button", onclick: fn }, "text", icon("undo"))   an html element
 *   s("path", { class: "line", d })                                                  an svg element
 *   keyed(parent, ["a", "b"], (key) => h("div"))    children of `parent` made to be exactly these, in this order:
 *                                                   existing ones are kept (by key), missing created, others removed
 *
 * Attributes: `class`, `style` (text), `on<event>` (a listener), anything else is set as an attribute
 * (true: present and empty; false, null, undefined: not set).
 */

type Attrs = Record<string, unknown>;
type Child = Node | string | null | undefined | false;

function fill<E extends Element>(el: E, attrs: Attrs | null | undefined, children: Child[]): E {
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith("on") && typeof value === "function") {
      el.addEventListener(name.slice(2), value as EventListener);
    } else {
      el.setAttribute(name, value === true ? "" : String(value));
    }
  }
  for (const child of children) {
    if (child !== null && child !== undefined && child !== false) el.append(child);
  }
  return el;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...children: Child[]) {
  return fill(document.createElement(tag), attrs, children);
}

export function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs?: Attrs | null, ...children: Child[]) {
  return fill(document.createElementNS("http://www.w3.org/2000/svg", tag), attrs, children);
}

const KEY = "data-key";

export function keyed<E extends Element>(parent: Element, keys: string[], create: (key: string) => E): E[] {
  const old = new Map<string, E>();
  for (const child of [...parent.children]) {
    const key = child.getAttribute(KEY);
    if (key !== null) old.set(key, child as E);
  }
  const wanted = new Set(keys);
  for (const [key, child] of old) {
    if (!wanted.has(key)) child.remove();
  }
  const result = keys.map((key) => {
    const found = old.get(key);
    if (found) return found;
    const made = create(key);
    made.setAttribute(KEY, key);
    return made;
  });
  // only what is not where it should be is moved: moving an element takes the focus away from what is in it
  let previous: Element | null = null;
  for (const child of result) {
    const expected: Element | null = previous ? previous.nextElementSibling : parent.firstElementChild;
    if (child !== expected) parent.insertBefore(child, expected);
    previous = child;
  }
  return result;
}

// set or remove an attribute, only when it differs: untouched DOM keeps hover and open tooltips steady
export function attr(el: Element, name: string, value: string | null) {
  if (value === null) {
    if (el.hasAttribute(name)) el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

export function text(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value;
}
