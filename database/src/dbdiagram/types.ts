/**
 * Types of the React component <DbDiagram /> (./DbDiagram.tsx). It is a wrapper of the web component
 * <db-diagram> (../wc/), so these are the types of the web component (../wc/types.ts, read the comments there)
 * plus what React adds to the props of the two functions rendering a table and a row.
 *
 *   type Mine = {
 *     schema: DbSchema<{ owner: string }, { pii?: boolean }>;   // meta of a table, meta of a column
 *     positions: DbPositions;
 *     notes: DbNotes;
 *   };
 *
 *   <DbDiagram<Mine> renderRow={MyRow} ... />        // function MyRow(props: RowProps<Mine>) { ... }
 *
 * Only types here, nothing at runtime.
 */

import type { ReactNode } from "react";
import type { RowProps as BaseRowProps, TableProps as BaseTableProps } from "../wc/types.ts";
import type { DiagramTypes } from "../wc/types.ts";

export type { ColumnMetaOf, ColumnOf, DiagramTypes, TableMetaOf, TableOf } from "../wc/types.ts";

/**
 * Props of the React component rendering one row: the prop renderRow of <DbDiagram />.
 * What it returns is rendered inside of the element of the row, which the diagram creates and owns
 * (class, data-*). Keep the height of the row.
 */
export type RowProps<T extends DiagramTypes = DiagramTypes> = BaseRowProps<T> & {
  // the element of the row what is returned gets rendered into. <RowView /> needs it: pass all props to it
  element: HTMLElement;
  // for <RowView />: what to add to the default row, it lands before the pencil of the note
  children?: ReactNode;
};

/**
 * Props of the React component rendering one table: the prop renderTable of <DbDiagram />.
 * props.rows is the element with the rows (not a React node): a table of your own has to put it somewhere
 * inside of props.element itself, <TableView /> does it.
 */
export type TableProps<T extends DiagramTypes = DiagramTypes> = BaseTableProps<T> & {
  // the element of the table what is returned gets rendered into
  element: HTMLElement;
  // for <TableView />: what to add to the default header, it lands after the name
  children?: ReactNode;
};
