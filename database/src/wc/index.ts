/**
 * The entry of the web component <db-diagram>: importing this file registers the element and gives everything
 * a page needs to work with it.
 *
 *   import { DbDiagramElement, defaultRenderRow, rowExtra } from "./wc/index.ts";
 *
 *   const diagram = document.createElement("db-diagram");      // or <db-diagram> in the html
 *   diagram.schemas = schema;
 *   diagram.addEventListener("schemas", (e) => console.log(e.detail));
 *
 * Taking it to another project: copy this whole directory (src/wc/) and install its one npm package,
 * `interestfor` (the polyfill the tooltips need outside of Chrome / Edge). No framework.
 * The project has to compile TypeScript with `allowImportingTsExtensions` (imports carry the .ts extension) and
 * its bundler has to give the text of a css file for an import ending with "?inline" (Vite does): that is how
 * the styles get into the shadow root.
 *
 * Everything about the element itself: the top comment of ./db-diagram.ts.
 */

import { DbDiagramElement } from "./db-diagram.ts";

export const TAG = "db-diagram";

if (!customElements.get(TAG)) customElements.define(TAG, DbDiagramElement);

declare global {
  interface HTMLElementTagNameMap {
    "db-diagram": DbDiagramElement;
  }
}

export { DbDiagramElement };
export { defaultRenderRow, rowExtra, editable } from "./row.ts";
export { defaultRenderTable, tableExtra } from "./table.ts";
export { defaultRenderNote } from "./note.ts";
export { defaultGenerateName } from "./io.ts";
export { setTip, TIPS } from "./tips.ts";
export { h, s } from "./dom.ts";
export { icon } from "./icons.ts";
export type {
  DiagramEvents,
  DiagramTypes,
  NoteRenderer,
  RowProps,
  RowRenderer,
  TableProps,
  TableRenderer,
} from "./types.ts";
export type { ColumnMetaOf, ColumnOf, TableMetaOf, TableOf } from "./types.ts";
export type * from "./schema.ts";
