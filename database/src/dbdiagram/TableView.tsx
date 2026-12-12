/**
 * <TableView /> - the default look of one table, for React: the header (color, name, note, remove), the rows
 * and the footer. The table itself is drawn by the web component (defaultRenderTable of ../wc/table.ts), this
 * component only asks for it and adds its children to it. Use it in a custom table given to
 * <DbDiagram renderTable={...} />:
 *
 *   // the default table + something of yours in its header (children land after the name)
 *   function OwnedTable(props: TableProps<Mine>) {
 *     return (
 *       <TableView<Mine> {...props}>
 *         <small onClick={() => props.onMeta({ owner: "me" })}>{props.meta?.owner ?? "nobody"}</small>
 *       </TableView>
 *     );
 *   }
 *
 * A table of your own, without TableView: what you return is rendered inside of props.element, and props.rows
 * (an element holding the rows, not a React node) has to be put inside of props.element too, in an effect.
 *
 * <TableView<Mine> ...>: the type parameter has to be written, TypeScript can't work it out from the props.
 * Define the function outside of the component which renders <DbDiagram />.
 *
 * Css: the table lives in the shadow root of the web component, the css of the page doesn't reach it. Styles
 * of what you add go through the prop `css` of <DbDiagram />.
 */

import { useLayoutEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { h } from "../wc/dom.ts";
import { defaultRenderTable, tableExtra } from "../wc/table.ts";
import type { DiagramTypes, TableProps } from "./types.ts";

export default function TableView<T extends DiagramTypes = DiagramTypes>(props: TableProps<T>) {
  const { element, children } = props;
  // the children are rendered into this element, which is put into the place the default header has for additions
  const slot = useMemo(() => h("span", { class: "dbd-extra" }), []);

  useLayoutEffect(() => {
    defaultRenderTable(props, element);
    const extra = tableExtra(element);
    if (extra && slot.parentNode !== extra) extra.append(slot);
  });

  useLayoutEffect(() => () => slot.remove(), [slot]);

  return createPortal(children, slot);
}
