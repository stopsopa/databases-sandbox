/**
 * <DbDiagram /> - the React component drawing a relational database: tables and relations between columns
 * on an infinite canvas. It is a thin wrapper of the web component <db-diagram> (../wc/, read the top comment
 * of ../wc/db-diagram.ts for everything the diagram does): the element does all the work, this file only
 * translates props to its properties and its events to callbacks, and lets React components draw tables and rows.
 *
 *   <DbDiagram
 *     schemas={schema}                     // DbSchema: tables, columns, relations (required)
 *     positions={positions}                // DbPositions: where each table is (optional)
 *     notes={notes}                        // DbNotes: a note of each table and column (optional)
 *     onSchemas={(next) => ...}            // the new DbSchema, after every change of it made in the UI
 *     onPositions={(next) => ...}          // positions of ALL tables
 *     onNotes={(next) => ...}              // all notes
 *   />
 *
 * The three props take objects, never JSON text (what JSON.parse() returned). The events give objects, ready
 * for JSON.stringify(). The spec of the documents: ../wc/schema.ts.
 *
 * How the data flows: the element keeps the documents itself. A change made in the UI is drawn at once and
 * reported through the callback. A prop is given to the element when it CHANGES (by identity): passing back
 * what a callback gave changes nothing, passing another object replaces the document, and a prop which stays
 * undefined never resets what the user did. To load a different diagram from scratch (history, view) give the
 * component a new `key`.
 *
 * Other props:
 *   renderTable, renderRow   React components drawing a table / a row, to replace how they look and to work with
 *                            the metadata of tables and columns (`meta`, onMeta() in their props). Contracts:
 *                            ./types.ts. Defaults: what the web component draws. See ./TableView.tsx, ./RowView.tsx
 *   renderNote               (note, box) => void: fills the tooltip of a note with plain DOM
 *   css                      css injected into the shadow root of the element: the css of the page doesn't reach
 *                            the diagram, this is how anything inside of it is styled (also what custom rows add)
 *   generateName             () => string, names what "Save" saves
 *   viewPadding, noteMaxWidth, noteMaxHeight, className
 *
 * Type parameter: <DbDiagram<Mine> ...>, Mine describes the three documents and with them the metadata of
 * tables and columns, see ./types.ts.
 *
 * Taking it to another project: copy src/wc/ (the web component, needs the npm package interestfor) and
 * src/dbdiagram/ (this wrapper, needs only react and react-dom) next to each other. Nothing to set up in the entry file.
 *
 * The component fills its parent, which has to have a size.
 */

import { useEffect, useLayoutEffect, useReducer, useRef } from "react";
import type { ComponentType, ReactPortal } from "react";
import { createPortal } from "react-dom";
import "../wc/index.ts";
import type { DbDiagramElement } from "../wc/db-diagram.ts";
import type { NoteRenderer } from "../wc/types.ts";
import type { DiagramTypes, RowProps, TableProps } from "./types.ts";

// T: the types of the three documents, with them of the metadata of tables and columns. See ./types.ts
export type DbDiagramProps<T extends DiagramTypes = DiagramTypes> = {
  // the structure: an object (parsed JSON, not the text of it), see DbSchema in ../wc/schema.ts
  schemas: unknown;
  // the positions: an object (parsed JSON), see DbPositions. undefined: cascade layout
  positions?: unknown;
  // the notes: an object (parsed JSON), see DbNotes. undefined: no notes
  notes?: unknown;
  onSchemas?: (schema: T["schema"]) => void;
  onPositions?: (positions: T["positions"]) => void;
  onNotes?: (notes: T["notes"]) => void;
  // React components rendering one table and one row. Define them outside of the component rendering the
  // diagram. default: what the web component draws
  renderTable?: ComponentType<TableProps<T>>;
  renderRow?: ComponentType<RowProps<T>>;
  // fills the tooltip of a note (plain DOM). default: the type, a line, the text
  renderNote?: NoteRenderer;
  // css for the inside of the diagram (its shadow root): a string, a CSSStyleSheet or an array of them
  css?: DbDiagramElement["css"];
  // Called on every "Save", returns the name of what is saved: of the file when it is one (<name>.zip,
  // <name>.json), of the directory when there are several (<name>/schema.json...).
  // default: the time of saving + "_default_project_name"
  generateName?: () => string;
  // default: 320 and 240. The biggest size of the tooltip showing a note: a number is pixels, a string any
  // css length ("30vw", "20em"). A longer note is scrolled inside of the tooltip
  noteMaxWidth?: number | string;
  noteMaxHeight?: number | string;
  // default: 24. Distance in pixels between the top left corner of the tables and of the component at the start
  viewPadding?: number;
  className?: string;
};

// what a React component renders for one element of the diagram (a table or a row)
type Entry = { key: number; kind: "table" | "row"; props: object };

export default function DbDiagram<T extends DiagramTypes = DiagramTypes>(props: DbDiagramProps<T>) {
  const ref = useRef<DbDiagramElement>(null);
  // the tag in JSX is the element with the base types, here it is used with T
  const element = () => ref.current as unknown as DbDiagramElement<T>;

  // the props of the last render, for the listeners which are added once
  const latest = useRef(props);
  // what was given to the element, to give it only what changed
  const given = useRef<Partial<DbDiagramProps<T>>>({});

  // Elements of tables and rows which React components draw: the element asks (renderTable / renderRow of the
  // web component), here it is only written down, React renders it in a portal into that element.
  const entries = useRef(new Map<HTMLElement, Entry>());
  const nextKey = useRef(0);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  useLayoutEffect(() => {
    latest.current = props;
    const el = element();
    const before = given.current;

    const ask = (kind: Entry["kind"]) => (elementProps: object, target: HTMLElement) => {
      const key = entries.current.get(target)?.key ?? nextKey.current++;
      entries.current.set(target, { key, kind, props: elementProps });
      redraw();
    };
    // a renderer of the element only when there is a React component for it, otherwise its own default
    if (props.renderTable !== before.renderTable) el.renderTable = props.renderTable ? ask("table") : undefined;
    if (props.renderRow !== before.renderRow) el.renderRow = props.renderRow ? ask("row") : undefined;

    if (props.schemas !== before.schemas) el.schemas = props.schemas;
    if (props.positions !== before.positions) el.positions = props.positions;
    if (props.notes !== before.notes) el.notes = props.notes;
    if (props.css !== before.css) el.css = props.css;
    if (props.renderNote !== before.renderNote) el.renderNote = props.renderNote;
    if (props.generateName && props.generateName !== before.generateName) el.generateName = props.generateName;
    if (props.viewPadding !== undefined && props.viewPadding !== before.viewPadding) el.viewPadding = props.viewPadding;
    if (props.noteMaxWidth !== undefined && props.noteMaxWidth !== before.noteMaxWidth) {
      el.noteMaxWidth = props.noteMaxWidth;
    }
    if (props.noteMaxHeight !== undefined && props.noteMaxHeight !== before.noteMaxHeight) {
      el.noteMaxHeight = props.noteMaxHeight;
    }
    given.current = props;
  });

  useEffect(() => {
    const el = ref.current as unknown as DbDiagramElement<T>;
    const off = [
      el.on("schemas", (schema) => latest.current.onSchemas?.(schema)),
      el.on("positions", (positions) => latest.current.onPositions?.(positions)),
      el.on("notes", (notes) => latest.current.onNotes?.(notes)),
    ];
    return () => off.forEach((unsubscribe) => unsubscribe());
  }, []);

  const { renderTable: Table, renderRow: Row } = props;
  const portals: ReactPortal[] = [];
  // eslint-disable-next-line react-hooks/refs -- the list is written by the element between renders, redraw() follows every write
  for (const [target, entry] of entries.current) {
    // the table or the column is gone, or its kind is drawn by the element itself again
    const Component = entry.kind === "table" ? Table : Row;
    if (!target.isConnected || !Component) {
      // eslint-disable-next-line react-hooks/refs -- see above
      entries.current.delete(target);
      continue;
    }
    const all = { ...entry.props, element: target } as TableProps<T> & RowProps<T>;
    portals.push(createPortal(<Component {...all} />, target, String(entry.key)));
  }

  return (
    <>
      <db-diagram ref={ref} className={props.className} />
      {portals}
    </>
  );
}
