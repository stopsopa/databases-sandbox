/**
 * <RowView /> - the default look of one row of a table (one column of the database), for React.
 * The row itself is drawn by the web component (defaultRenderRow of ../wc/row.ts), this component only asks
 * for it and adds its children to it. Use it in a custom row given to <DbDiagram renderRow={...} />:
 *
 *   // the default row + something of yours in it (children land before the pencil of the note)
 *   function StarRow(props: RowProps<Mine>) {
 *     return (
 *       <RowView<Mine> {...props}>
 *         <button onClick={() => props.onMeta({ ...props.meta, starred: !props.meta?.starred })}>★</button>
 *       </RowView>
 *     );
 *   }
 *
 *   // or a row of your own, without RowView: what you return is rendered inside of the element of the row
 *   function PlainRow(props: RowProps<Mine>) {
 *     return <span>{props.column.name}</span>;
 *   }
 *
 * <RowView<Mine> ...>: the type parameter has to be written, TypeScript can't work it out from the props.
 * Define the function outside of the component which renders <DbDiagram />: a new function on every render
 * would remount all rows every time.
 *
 * Css: the row lives in the shadow root of the web component, the css of the page doesn't reach it. Styles of
 * what you add go through the prop `css` of <DbDiagram />.
 */

import { useLayoutEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { h } from "../wc/dom.ts";
import { defaultRenderRow, rowExtra } from "../wc/row.ts";
import type { DiagramTypes, RowProps } from "./types.ts";

export default function RowView<T extends DiagramTypes = DiagramTypes>(props: RowProps<T>) {
  const { element, children } = props;
  // the children are rendered into this element, which is put into the place the default row has for additions
  const slot = useMemo(() => h("span", { class: "dbd-extra" }), []);

  useLayoutEffect(() => {
    defaultRenderRow(props, element);
    const extra = rowExtra(element);
    if (extra && slot.parentNode !== extra) extra.append(slot);
  });

  useLayoutEffect(() => () => slot.remove(), [slot]);

  return createPortal(children, slot);
}
