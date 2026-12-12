/**
 * The types <db-diagram> (./db-diagram.ts) is generic over, and the props of the two functions which render
 * a table and a row. Only types here, nothing at runtime.
 *
 * The element takes ONE type parameter describing its three documents:
 *
 *   type DiagramTypes = { schema: DbSchema; positions: DbPositions; notes: DbNotes };   // the base form
 *
 * Give your own to say what the metadata of tables and columns is (Table.meta, Column.meta of ./schema.ts):
 *
 *   type Mine = {
 *     schema: DbSchema<{ owner: string }, { pii?: boolean }>;   // meta of a table, meta of a column
 *     positions: DbPositions;
 *     notes: DbNotes;
 *   };
 *
 *   const diagram = document.querySelector<DbDiagramElement<Mine>>("db-diagram")!;
 *   diagram.on("schemas", (schema) => schema.tables[0].meta?.owner);     // typed: string | undefined
 *   diagram.renderRow = (props, row) => { ... props.meta?.pii ... props.onMeta({ pii: true }) ... };
 *
 * `meta` is always optional: tables and columns created in the UI don't have one until onMeta() gives it.
 * The types are a promise of the caller: at runtime the documents are validated against the base spec only,
 * what is inside of `meta` is not checked.
 */

import type { DbNotes, DbPositions, DbSchema, Note, Point } from "./schema.ts";

export type DiagramTypes = {
  schema: DbSchema;
  positions: DbPositions;
  notes: DbNotes;
};

// the types of a table, of a column and of their metadata, as the given documents define them
export type TableOf<T extends DiagramTypes> = T["schema"]["tables"][number];
export type ColumnOf<T extends DiagramTypes> = TableOf<T>["columns"][number];
export type TableMetaOf<T extends DiagramTypes> = TableOf<T>["meta"];
export type ColumnMetaOf<T extends DiagramTypes> = ColumnOf<T>["meta"];

/**
 * What the function rendering one row (one column of a table) gets. See RowRenderer.
 */
export type RowProps<T extends DiagramTypes = DiagramTypes> = {
  table: TableOf<T>;
  column: ColumnOf<T>;
  // position of the column in the table
  index: number;
  // column.meta
  meta: ColumnMetaOf<T>;
  // the note of the column (the third document)
  note: Note | undefined;
  // true while this column is being dragged to another place in the table
  sorting: boolean;

  // Changes. Each is one operation of the diagram: validated, undoable, emitted as the "schemas" event.
  // keys set to undefined are removed from the column
  onUpdate: (patch: Partial<ColumnOf<T>>) => void;
  // undefined removes the metadata
  onMeta: (meta: ColumnMetaOf<T>) => void;
  onRemove: () => void;
  // opens the dialog of the note
  onNote: () => void;
  // for "pointerdown" of the handles: start drawing a relation from this column / dragging it up or down
  onStartLink: (e: PointerEvent) => void;
  onStartSort: (e: PointerEvent) => void;
};

/**
 * What the function rendering one table gets. See TableRenderer.
 */
export type TableProps<T extends DiagramTypes = DiagramTypes> = {
  table: TableOf<T>;
  // table.meta
  meta: TableMetaOf<T>;
  // the note of the table itself
  note: Note | undefined;
  // top left corner on the canvas
  at: Point;
  // true while the table is being dragged
  dragging: boolean;
  // colors used by tables of the schema, offered when picking one
  palette: string[];
  // The element holding the rows, already rendered with renderRow. It has to end up somewhere inside of the
  // table, as it is. The same element on every call.
  rows: HTMLElement;

  onRename: (name: string) => void;
  // undefined: back to the default color
  onColor: (color: string | undefined) => void;
  // undefined removes the metadata
  onMeta: (meta: TableMetaOf<T>) => void;
  onRemove: () => void;
  onAddColumn: () => void;
  onNote: () => void;
};

/**
 * The function rendering one row: the property renderRow of <db-diagram>, the default is defaultRenderRow
 * (./row.ts).
 *
 * `row` is the element of the row. The diagram creates it, keeps it for as long as the column exists and owns
 * its attributes (class, data-*, part): the function only fills it. It is called every time anything changes,
 * always with the same element for the same column, so it has to cope with the element already being filled:
 * build the content when the element is empty, update it otherwise (or simply build it again every time:
 * shorter, but an input of the row loses the focus on every change).
 * Keep the height of the row (css): lines of relations are calculated from it, not measured.
 *
 *   // the default row + something of yours in it
 *   diagram.renderRow = (props, row) => {
 *     defaultRenderRow(props, row);
 *     const extra = rowExtra(row);                       // the place for additions, in the default row
 *     let star = extra.querySelector("button");
 *     if (!star) {
 *       star = extra.appendChild(document.createElement("button"));
 *       star.textContent = "★";
 *     }
 *     star.onclick = () => props.onMeta({ ...props.meta, starred: !props.meta?.starred });
 *     star.classList.toggle("on", props.meta?.starred === true);
 *   };
 */
export type RowRenderer<T extends DiagramTypes = DiagramTypes> = (props: RowProps<T>, row: HTMLElement) => void;

/**
 * The function rendering one table: the property renderTable of <db-diagram>, the default is
 * defaultRenderTable (./table.ts). The same rules as RowRenderer: `table` is the element of the table, created
 * and positioned by the diagram, the function fills it and is called again on every change.
 * props.rows (an element) has to be placed inside. Keep the height of what is above the rows (css).
 */
export type TableRenderer<T extends DiagramTypes = DiagramTypes> = (props: TableProps<T>, table: HTMLElement) => void;

// fills the tooltip of a note: the property renderNote of <db-diagram>, the default is defaultRenderNote
export type NoteRenderer = (note: Note, box: HTMLElement) => void;

// detail of the three events of <db-diagram>, by the name of the event
export type DiagramEvents<T extends DiagramTypes = DiagramTypes> = {
  schemas: T["schema"];
  positions: T["positions"];
  notes: T["notes"];
};
