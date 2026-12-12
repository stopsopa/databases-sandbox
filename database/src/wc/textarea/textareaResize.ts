/**
 * COPY of textareaResize.ts of the textarea-resize skill, PATCHED in this project so it works for a textarea
 * inside of a shadow root (the web component <db-diagram>, src/wc/). Every change is marked with
 * "PATCH(shadow-dom)", they belong upstream.
 *   1. the style of a textarea and the check of its id being unique use the tree the textarea is in
 *      (its shadow root), not document
 *   2. the "input" listener on document takes the real target from composedPath(): for an event coming out of
 *      a shadow root e.target is the host
 *   3. watchTextareaAutoResizeIn(root): new export. The observers of the library watch document, which doesn't
 *      include shadow roots: this one tells it to watch a shadow root too. Returns the function stopping it.
 * Without a shadow root nothing changes.
 */
// ".js" extension on purpose: transpile.sh doesn't bundle, so the generated textareaResize.js keeps this import as is
import { addCss, removeCss } from "./addCss.ts";

/**
 * Don't forget to import both
 *
 * import '../components/TextareaResize.css';
 * import '../components/textareaResize';
 *
 * To take exclusive control (don't allow user to resize textarea himself) add
 *   resize: none;
 *
 * NOTICE (skill copy): TextareaResize.css in the original project contains only a commented out
 * `field-sizing: content` alternative, so it is not shipped with the skill - import just this file.
 */

let count = 0;
let handleInput: ((e: Event) => void) | null = null;
let observer: MutationObserver | null = null;
let resizeObserver: ResizeObserver | null = null;

let originalValueDescriptor: PropertyDescriptor | undefined;

const th = (msg: string) => new Error(`textareaResize.ts error: ${msg}`);

// PATCH(shadow-dom): the tree a textarea is in: its shadow root, or document
const lastRoot = new WeakMap<HTMLTextAreaElement, Document | ShadowRoot>();

function rootOf(target: HTMLTextAreaElement): Document | ShadowRoot {
  const root = target.getRootNode();
  if (root instanceof ShadowRoot || root instanceof Document) {
    lastRoot.set(target, root);
    return root;
  }
  // already removed from the page: where it was the last time
  return lastRoot.get(target) ?? document;
}

function resizeTextarea(target: HTMLTextAreaElement, mode: "update" | "delete") {
  if (target.matches("textarea[data-textareaautoresize]")) {
    const id = target.getAttribute("data-textareaautoresize");

    if (typeof id !== "string" || !id.trim()) {
      console.error(
        `textarea[data-textareaautoresize] should have non-empty data-textareaautoresize attribute, target:`,
        target
      );
      return;
    }

    {
      const selector = `textarea[data-textareaautoresize="${id}"]`;
      // PATCH(shadow-dom): unique in its own tree
      const list = Array.from(rootOf(target).querySelectorAll(selector));

      if (list.length > 1) {
        throw th(`There should be just one ${selector} but there are ${list.length}`);
      }
    }

    // console.log("triggered", target, mode, log);

    if (mode === "update") {
      addCss(`textarea[data-textareaautoresize="${id}"]{opacity: 0;height: auto;}`, {
        id,
        root: rootOf(target),
      });

      requestAnimationFrame(() => {
        const height = target.scrollHeight;

        addCss(`textarea[data-textareaautoresize="${id}"]{overflow-y: hidden;resize: none;height:${height}px;}`, {
          id,
          root: rootOf(target),
        });
      });

      return;
    }

    removeCss({ id, root: rootOf(target) });
  }
}

function handleAddedNode(node: Node) {
  if (!(node instanceof Element)) {
    return;
  }

  if (node instanceof HTMLTextAreaElement) {
    resizeTextarea(node, "update");
    resizeObserver?.observe(node);
  }

  node.querySelectorAll<HTMLTextAreaElement>("textarea").forEach((textarea) => {
    resizeTextarea(textarea, "update");
    resizeObserver?.observe(textarea);
  });
}

function handleRemovedNode(node: Node) {
  if (!(node instanceof Element)) {
    return;
  }

  if (node instanceof HTMLTextAreaElement) {
    resizeTextarea(node, "delete");
    resizeObserver?.unobserve(node);
  }

  node.querySelectorAll<HTMLTextAreaElement>("textarea").forEach((textarea) => {
    resizeTextarea(textarea, "delete");
    resizeObserver?.unobserve(textarea);
  });
}

function initListener() {
  if (count === 0) {
    handleInput = (e: Event) => {
      // PATCH(shadow-dom): out of a shadow root e.target is the host, the textarea is the first in the path
      const target = e.composedPath()[0] ?? e.target;

      if (target instanceof HTMLTextAreaElement) {
        resizeTextarea(target, "update");
      }
    };

    document.addEventListener("input", handleInput);

    observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach(handleAddedNode);
        mutation.removedNodes.forEach(handleRemovedNode);

        if (
          mutation.type === "attributes" &&
          mutation.attributeName === "width" &&
          mutation.target instanceof HTMLTextAreaElement
        ) {
          resizeTextarea(mutation.target, "update");
        }
      });
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["width"],
    });

    resizeObserver = new ResizeObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.target instanceof HTMLTextAreaElement) {
          resizeTextarea(entry.target, "update");
        }
      });
    });

    document.querySelectorAll<HTMLTextAreaElement>("textarea[data-textareaautoresize]").forEach((textarea) => {
      resizeObserver?.observe(textarea);
    });

    originalValueDescriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");

    if (originalValueDescriptor?.get && originalValueDescriptor?.set) {
      const originalGet = originalValueDescriptor.get;
      const originalSet = originalValueDescriptor.set;

      Object.defineProperty(HTMLTextAreaElement.prototype, "value", {
        configurable: originalValueDescriptor.configurable,
        enumerable: originalValueDescriptor.enumerable,

        get() {
          return originalGet.call(this);
        },

        set(value: string) {
          originalSet.call(this, value);

          resizeTextarea(this, "update");
        },
      });
    }
  }

  count++;
}

function tearDownListener() {
  if (count > 0) {
    count--;

    if (count === 0) {
      if (handleInput !== null) {
        document.removeEventListener("input", handleInput);
        handleInput = null;
      }

      if (observer !== null) {
        observer.disconnect();
        observer = null;
      }

      if (resizeObserver !== null) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }

      if (originalValueDescriptor) {
        Object.defineProperty(HTMLTextAreaElement.prototype, "value", originalValueDescriptor);

        originalValueDescriptor = undefined;
      }
    }
  }
}

/**
 * PATCH(shadow-dom): watch also a shadow root for textareas added, removed and resized (document is watched by
 * initListener, but it doesn't see into shadow roots). Returns the function stopping it.
 */
function watchRoot(root: ShadowRoot) {
  const mutations = new MutationObserver((list) => {
    list.forEach((mutation) => {
      mutation.addedNodes.forEach(handleAddedNode);
      mutation.removedNodes.forEach(handleRemovedNode);
    });
  });
  mutations.observe(root, { childList: true, subtree: true });

  root.querySelectorAll<HTMLTextAreaElement>("textarea[data-textareaautoresize]").forEach((textarea) => {
    resizeTextarea(textarea, "update");
    resizeObserver?.observe(textarea);
  });

  return () => mutations.disconnect();
}

// Auto-initialize if in browser
if (typeof window !== "undefined" && typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initListener);
  } else {
    initListener();
  }
}

// Named exports
export {
  initListener as initTextareaAutoResize,
  tearDownListener as tearDownTextareaAutoResize,
  watchRoot as watchTextareaAutoResizeIn,
};

// Default export
export default {
  initTextareaAutoResize: initListener,
  tearDownTextareaAutoResize: tearDownListener,
};
