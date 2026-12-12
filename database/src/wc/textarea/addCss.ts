/**
 * COPY of addCss.ts of the textarea-resize skill, PATCHED in this project so it works for a textarea inside of
 * a shadow root (the web component <db-diagram>, src/wc/). Every change is marked with "PATCH(shadow-dom)",
 * they belong upstream.
 *   option `root`: where the <style> lives. A style in <head> doesn't reach into a shadow root, so for
 *   a textarea in one the style has to be in that shadow root. Default: document, as before.
 */
type OptType = {
  id?: string;
  // PATCH(shadow-dom): the tree the style belongs to, default: document
  root?: Document | ShadowRoot;
};

export function removeCss(options: OptType = {}) {
  const { id, root = document } = options;

  if (typeof id !== "string" || !id.trim()) {
    return;
  }

  const styleId = `css_${id.trim()}`;
  const styleElement = root.querySelector(`#${styleId}`);

  if (styleElement) {
    styleElement.remove();
  }
}

export function addCss(css: string, options: OptType = {}) {
  // debugger;
  const { id, root = document } = options;

  let styleId: string | undefined;
  let styleElement: HTMLStyleElement | undefined;

  // PATCH(shadow-dom): in a shadow root the style is appended to the root itself
  const head = root instanceof ShadowRoot ? root : document.head || document.getElementsByTagName("head")[0];

  if (typeof id === "string" && id.trim()) {
    styleId = `css_${id.trim()}`;

    styleElement = root.querySelector(`#${styleId}`) as HTMLStyleElement;
  }

  if (!styleElement) {
    styleElement = document.createElement("style");

    if (styleId) {
      styleElement.id = styleId;
    }

    head.appendChild(styleElement);
  }

  styleElement.textContent = css;

  return {
    unmountStyle: () => {
      styleElement?.remove();
    },
    styleElement,
  };
}
