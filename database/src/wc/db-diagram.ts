/**
 * <db-diagram> - a web component (custom element, shadow DOM, no framework) drawing a
 * relational database: tables and relations between columns on an infinite canvas, in the fashion of the
 * designer of phpMyAdmin. Fully driven by three JSON documents (spec: ./schema.ts).
 *
 *   import "./wc/index.ts";                                   // registers the element
 *
 *   <db-diagram></db-diagram>
 *
 *   const diagram = document.querySelector("db-diagram");
 *   diagram.schemas = schema;                                 // DbSchema: tables, columns, relations (required)
 *   diagram.positions = positions;                            // DbPositions: where each table is (optional)
 *   diagram.notes = notes;                                    // DbNotes: a note of each table and column (optional)
 *
 *   diagram.addEventListener("schemas", (e) => save(e.detail));     // the new DbSchema, after every change of it
 *   diagram.addEventListener("positions", (e) => save(e.detail));   // positions of ALL tables
 *   diagram.addEventListener("notes", (e) => save(e.detail));       // all notes
 *   const off = diagram.on("schemas", (schema) => ...);             // the same, typed, returns the unsubscribe
 *
 * The properties take objects, never JSON text (what JSON.parse() returned): they are validated and the list of
 * problems is shown instead of the diagram when they are not valid. The events give objects (detail), ready for
 * JSON.stringify(). They bubble and cross shadow roots.
 *
 * How the data flows: the element keeps the documents itself. A change made in the UI updates them, redraws and
 * fires the event of each document which changed. Setting a property replaces that document (the history of
 * undo stays). Without `positions` the tables are laid out in a cascade (./layout.ts), without `notes` there
 * are none.
 *
 * Other properties:
 *   renderTable, renderRow   functions drawing a table / a row, to replace how they look and to work with the
 *                            metadata of tables and columns. Contracts: ./types.ts. Defaults: ./table.ts, ./row.ts
 *   renderNote               fills the tooltip of a note. Default: defaultRenderNote of ./note.ts. Set it
 *                            before the documents: a tooltip is filled when its note is first drawn
 *   css                      css injected into the shadow root (a string, a CSSStyleSheet or an array of them),
 *                            after the styles of the element, so it wins. Classes: ./db-diagram.css
 *   generateName             () => string, names what "Save" saves. Default: defaultGenerateName of ./io.ts
 *   viewPadding              default 24 (attribute view-padding): distance between the top left corner of the
 *                            tables and of the element after the first schema was given
 *   noteMaxWidth, noteMaxHeight   default 320, 240 (attributes note-max-width, note-max-height): the biggest
 *                            size of the tooltip of a note, a number is pixels, a string any css length
 *
 * Methods: undo(), redo(), fit() (the canvas back to the top left corner of the tables), save(format),
 * load(files) (see ./io.ts for the formats).
 *
 * Styling from the page (the shadow root keeps everything else out): the --dbd-* variables set on the element,
 * ::part(table | header | row | toolbar), and the `css` property.
 *
 * Type parameter: DbDiagramElement<T>, T describes the three documents and with them the metadata of tables and
 * columns, see ./types.ts.
 *
 * In the UI: drag a header to move a table, drag the background (or scroll) to move the canvas, ctrl/cmd +
 * scroll to zoom, double click a name, a type or a default value to edit it, drag the dot on the right of
 * a column onto another column to create a relation, click a line to select it (Delete removes it), drag
 * a line to lead it through a point (ctrl / cmd / alt + click a point removes it), drag the grip of a column
 * to reorder, the pencil writes a note, the dot in a header picks the color. Every operation can be undone
 * (ctrl/cmd + Z, ctrl/cmd + shift + Z). "Save" / "Load" download the documents and load them back.
 *
 * The element fills its parent, which has to have a size.
 */

import { attr, h, keyed, s, text } from "./dom.ts";
import { addColumn, addRelation, addTable, moveColumn, removeColumn, removeRelation, removeTable } from "./edit.ts";
import { renameTable, setTableColor, setTableMeta, tableColors, updateColumn } from "./edit.ts";
import { icon } from "./icons.ts";
import { defaultGenerateName, filesWarning, readFiles, saveDocuments } from "./io.ts";
import type { Format } from "./io.ts";
import { BORDER, FALLBACK_W, FOOTER_H, HEADER_H, ROW_H, STUB } from "./layout.ts";
import { columnY, endMark, resolvePositions, sides, toPositions, topLeft } from "./layout.ts";
import { findRoute, mapRouteRefs, readRoutes, setRoute, shiftRoutes } from "./layout.ts";
import { nearestSegment, routeSegments, segmentsMiddle, segmentsPath } from "./layout.ts";
import type { Anchor, PositionMap, Route, Segment } from "./layout.ts";
import { createNoteDialog } from "./note.ts";
import { EMPTY_NOTES, getNote, pruneNotes, renameColumnNotes, renameTableNotes, setNote } from "./notes.ts";
import { defaultRenderRow } from "./row.ts";
import { formatIssue, validateNotes, validatePositions, validateSchema } from "./schema.ts";
import type { Column, ColumnRef, DbNotes, DbPositions, DbSchema, Issue, Note, Point, Relation } from "./schema.ts";
import { defaultRenderTable } from "./table.ts";
import { bindTooltips, setTip, sharedTips, TIPS } from "./tips.ts";
import type { ColumnOf, DiagramEvents, DiagramTypes, NoteRenderer, RowProps, RowRenderer } from "./types.ts";
import type { TableOf, TableProps, TableRenderer } from "./types.ts";
import styles from "./db-diagram.css?inline";
import popoverStyles from "./popover/popover.css?inline";

const th = (msg: string) => new Error(`src/wc/db-diagram.ts error: ${msg}`);

type View = { x: number; y: number; zoom: number };

// all documents as they were at some moment
type Snapshot = { schema: DbSchema; positions: DbPositions; notes: DbNotes };

// a relation which can be drawn, with its geometry
type Line = { relation: Relation; i: number; points: Point[]; from: Anchor; to: Anchor; segments: Segment[] };

type Css = string | CSSStyleSheet;

const ZOOM_MIN = 0.2;
const ZOOM_MAX = 2;
// how many operations can be undone
const HISTORY_LIMIT = 200;
const GRID = 24;
// a table starts to move only after the pointer moved that far, so a click or a double click changes nothing
const DRAG_THRESHOLD = 3;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const cssLength = (value: number | string) => (typeof value === "number" ? `${value}px` : value);

const sheet = (css: string) => {
  const result = new CSSStyleSheet();
  result.replaceSync(css);
  return result;
};

// shared by all instances
let baseSheets: CSSStyleSheet[] | undefined;

/**
 * Follows the pointer until it is released, wherever it goes (listeners on window).
 */
function track(onMove: (e: PointerEvent) => void, onUp: (e: PointerEvent) => void) {
  const up = (e: PointerEvent) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    onUp(e);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

// the element which was really pressed, also when the event already left the shadow root
const origin = (e: Event) => e.composedPath()[0];

const isControl = (target: EventTarget | null | undefined) =>
  target instanceof Element && target.closest("input, button, .dbd-handle, .dbd-colors, .dbd-grip") !== null;

export class DbDiagramElement<T extends DiagramTypes = DiagramTypes> extends HTMLElement {
  static observedAttributes = ["view-padding", "note-max-width", "note-max-height"];

  // ---- the documents. positions undefined: nothing was given and nothing was moved yet, cascade
  private schema: DbSchema | undefined;
  private positionsDoc: DbPositions | undefined;
  private notesDoc: DbNotes = EMPTY_NOTES;
  // what is wrong with what was given, by the name of the property
  private invalid: Record<string, Issue[]> = {};

  // ---- options
  private rowRenderer: RowRenderer<T> | undefined;
  private tableRenderer: TableRenderer<T> | undefined;
  private noteRenderer: NoteRenderer | undefined;
  private customCss: Css | Css[] | undefined;
  generateName: () => string = defaultGenerateName;
  private padding = 24;
  private noteWidth: number | string = 320;
  private noteHeight: number | string = 240;

  // ---- state of the UI
  private view: View = { x: 0, y: 0, zoom: 1 };
  // the view was aligned to the tables: done once, when the first valid schema is there
  private fitted = false;
  // the table being dragged, it becomes a part of the positions when it is dropped
  private drag: { name: string; at: Point } | null = null;
  // the relation being drawn
  private link: { from: ColumnRef; to: Point } | null = null;
  // the line being led: its points while one of them is dragged
  private bend: Route | null = null;
  private selected: number | null = null;
  // the column being dragged to another place in its table
  private sort: { table: string; from: number; to: number } | null = null;
  private widths: Record<string, number> = {};
  // tables brought to the front by touching them, the last one is on the top
  private raised: string[] = [];
  private notice: string | null = null;
  // a message which is not an error: where the files were saved
  private info: string | null = null;
  // undo: the states before each operation, the last one is the most recent. redo: the states which were undone
  private history: { undo: Snapshot[]; redo: Snapshot[] } = { undo: [], redo: [] };
  // was the last press of the pointer inside of the element: then the keyboard shortcuts of the history are ours
  private active = false;

  // ---- derived on every render, kept for the handlers
  private resolved: PositionMap = {};
  private routes: Route[] = [];
  private lines: Line[] = [];

  // ---- DOM
  private root: ShadowRoot;
  private dom: ReturnType<DbDiagramElement<T>["build"]>;
  private observer: ResizeObserver;
  private rowsOf = new WeakMap<HTMLElement, HTMLElement>();
  private scheduled = false;
  private cleanup: (() => void)[] = [];

  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
    baseSheets ??= [sheet(popoverStyles), sheet(styles)];
    this.root.adoptedStyleSheets = baseSheets;
    this.dom = this.build();
    bindTooltips(this.root);
    // width of the tables is the only thing taken from the DOM
    this.observer = new ResizeObserver(() => {
      let changed = false;
      for (const el of this.dom.tables.children) {
        const name = (el as HTMLElement).dataset.dbdBox!;
        const width = (el as HTMLElement).offsetWidth;
        if (this.widths[name] !== width) {
          this.widths[name] = width;
          changed = true;
        }
      }
      if (changed) this.update();
    });
  }

  // ================================================================ public interface

  get schemas(): T["schema"] | undefined {
    return this.schema as T["schema"] | undefined;
  }

  set schemas(value: unknown) {
    if (value === this.schema) return;
    const result = validateSchema(value);
    if (result.ok) {
      this.schema = result.value;
      delete this.invalid.schemas;
    } else {
      this.invalid.schemas = result.issues;
    }
    this.update();
  }

  get positions(): T["positions"] | undefined {
    return this.positionsDoc as T["positions"] | undefined;
  }

  // undefined: back to the cascade layout
  set positions(value: unknown) {
    if (value === this.positionsDoc) return;
    delete this.invalid.positions;
    if (value === undefined || value === null) {
      this.positionsDoc = undefined;
    } else {
      const result = validatePositions(value);
      if (result.ok) this.positionsDoc = result.value;
      else this.invalid.positions = result.issues;
    }
    this.update();
  }

  get notes(): T["notes"] {
    return this.notesDoc as T["notes"];
  }

  // undefined: no notes
  set notes(value: unknown) {
    if (value === this.notesDoc) return;
    delete this.invalid.notes;
    if (value === undefined || value === null) {
      this.notesDoc = EMPTY_NOTES;
    } else {
      const result = validateNotes(value);
      if (result.ok) this.notesDoc = result.value;
      else this.invalid.notes = result.issues;
    }
    this.update();
  }

  get renderRow(): RowRenderer<T> | undefined {
    return this.rowRenderer;
  }

  // undefined: the default one. Changing it draws all rows again, from empty elements
  set renderRow(value: RowRenderer<T> | undefined) {
    if (value === this.rowRenderer) return;
    this.rowRenderer = value;
    this.dom.tables.replaceChildren();
    this.update();
  }

  get renderTable(): TableRenderer<T> | undefined {
    return this.tableRenderer;
  }

  set renderTable(value: TableRenderer<T> | undefined) {
    if (value === this.tableRenderer) return;
    this.tableRenderer = value;
    this.dom.tables.replaceChildren();
    this.update();
  }

  get renderNote(): NoteRenderer | undefined {
    return this.noteRenderer;
  }

  set renderNote(value: NoteRenderer | undefined) {
    this.noteRenderer = value;
  }

  get css(): Css | Css[] | undefined {
    return this.customCss;
  }

  set css(value: Css | Css[] | undefined) {
    this.customCss = value;
    const list = value === undefined ? [] : Array.isArray(value) ? value : [value];
    this.root.adoptedStyleSheets = [...baseSheets!, ...list.map((css) => (typeof css === "string" ? sheet(css) : css))];
  }

  get viewPadding() {
    return this.padding;
  }

  set viewPadding(value: number) {
    this.padding = value;
  }

  get noteMaxWidth() {
    return this.noteWidth;
  }

  set noteMaxWidth(value: number | string) {
    this.noteWidth = value;
    this.update();
  }

  get noteMaxHeight() {
    return this.noteHeight;
  }

  set noteMaxHeight(value: number | string) {
    this.noteHeight = value;
    this.update();
  }

  // listens to one of the three events with the document itself as the argument. Returns the unsubscribe
  on<K extends keyof DiagramEvents<T>>(type: K, handler: (document: DiagramEvents<T>[K]) => void): () => void {
    const listener = (e: Event) => handler((e as CustomEvent<DiagramEvents<T>[K]>).detail);
    this.addEventListener(type, listener);
    return () => this.removeEventListener(type, listener);
  }

  undo() {
    this.travel("undo");
  }

  redo() {
    this.travel("redo");
  }

  // the canvas back to the top left corner of the tables, the zoom stays unless one is given
  fit(zoom = this.view.zoom) {
    const corner = topLeft(this.resolved);
    this.view = { x: this.padding - corner.x * zoom, y: this.padding - corner.y * zoom, zoom };
    this.update();
  }

  save(format: Format) {
    if (!this.schema) return;
    const documents = {
      schema: this.schema,
      positions: this.snapshot().positions,
      notes: pruneNotes(this.schema, this.notesDoc),
    };
    this.info = null;
    saveDocuments(documents, format, this.generateName())
      .then((message) => (this.info = message ?? null))
      .catch((e: unknown) => (this.notice = String(e)))
      .finally(() => this.update());
  }

  /**
   * One operation: what the files have replaces what is here, documents which were not in the files stay.
   * Anything wrong in any of the files: nothing is loaded.
   */
  async load(files: File[]) {
    if (!files.length || !this.schema) return;
    const { documents, errors } = await readFiles(files);
    if (errors.length) {
      this.notice = errors.join("; ");
      return this.update();
    }
    const nextSchema = documents.schema ?? this.schema;
    const nextNotes = documents.notes ? pruneNotes(nextSchema, documents.notes) : this.notesFor(nextSchema);
    if (!this.change(documents.schema ?? null, documents.positions ?? null, nextNotes)) return;
    this.selected = null;
    // the tables can be anywhere now: back to their top left corner
    this.resolved = resolvePositions(nextSchema, this.positionsDoc);
    this.fit();
  }

  // ================================================================ life cycle

  connectedCallback() {
    // Shortcuts of the history. On the document, not on the element: an operation often removes the element
    // which had the focus (a button of a removed table), the next ctrl + Z still has to work.
    const onPointerDown = (e: PointerEvent) => (this.active = e.composedPath().includes(this));
    const onKey = (e: KeyboardEvent) => {
      if (!this.active || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      // text fields have their own undo
      const el = origin(e);
      if (el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const key = e.key.toLowerCase();
      const direction = key === "z" ? (e.shiftKey ? "redo" : "undo") : key === "y" ? "redo" : null;
      if (!direction) return;
      e.preventDefault();
      this.travel(direction);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey);
    this.cleanup = [
      () => document.removeEventListener("pointerdown", onPointerDown, true),
      () => document.removeEventListener("keydown", onKey),
      this.dom.dialog.watch(this.root),
    ];
    this.update();
  }

  disconnectedCallback() {
    for (const off of this.cleanup) off();
    this.cleanup = [];
    this.observer.disconnect();
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null) {
    if (value === null) return;
    const number = Number(value);
    if (name === "view-padding" && Number.isFinite(number)) this.viewPadding = number;
    if (name === "note-max-width") this.noteMaxWidth = Number.isFinite(number) ? number : value;
    if (name === "note-max-height") this.noteMaxHeight = Number.isFinite(number) ? number : value;
  }

  // ================================================================ the documents

  private emit<K extends keyof DiagramEvents<T>>(type: K, document: DbSchema | DbPositions | DbNotes) {
    // what goes out is what T says: every operation keeps what it doesn't know about, `meta` included
    this.dispatchEvent(new CustomEvent(type, { detail: document, bubbles: true, composed: true }));
  }

  // the positions are a full document also when none were given (cascade): what is seen is what is kept
  private snapshot(): Snapshot {
    if (!this.schema) throw th("no schema");
    return {
      schema: this.schema,
      positions: toPositions(this.schema, this.resolved, this.routes),
      notes: this.notesDoc,
    };
  }

  private commit(schema: DbSchema | null, positions: DbPositions | null, notes: DbNotes | null) {
    if (schema) this.schema = schema;
    if (positions) this.positionsDoc = positions;
    if (notes) this.notesDoc = notes;
    this.update();
    if (schema) this.emit("schemas", schema);
    if (positions) this.emit("positions", positions);
    if (notes) this.emit("notes", notes);
  }

  /**
   * One operation of the user: a new schema, new positions, new notes or any of them together (null: not
   * changed). Everything what changes the documents goes through here: it refuses a schema which is not valid,
   * remembers the state from before as one step of the history, and fires the events.
   */
  private change(schema: DbSchema | null, positions: DbPositions | null, notes: DbNotes | null = null): boolean {
    if (schema) {
      const result = validateSchema(schema);
      if (!result.ok) {
        this.notice = result.issues.map(formatIssue).join("; ");
        this.update();
        return false;
      }
    }
    this.notice = null;
    this.history = { undo: [...this.history.undo, this.snapshot()].slice(-HISTORY_LIMIT), redo: [] };
    this.commit(schema, positions, notes);
    return true;
  }

  // one step back ("undo") or forward ("redo"): the current state goes to the other stack
  private travel(direction: "undo" | "redo") {
    const stack = this.history[direction];
    if (!stack.length || !this.schema) return;
    const target = stack[stack.length - 1];
    const now = this.snapshot();
    const other = direction === "undo" ? "redo" : "undo";
    this.history = { ...this.history, [direction]: stack.slice(0, -1), [other]: [...this.history[other], now] };
    this.selected = null;
    this.notice = null;
    // only what really differs: undoing a change of the schema doesn't touch the positions
    this.commit(
      same(target.schema, now.schema) ? null : target.schema,
      same(target.positions, now.positions) ? null : target.positions,
      same(target.notes, now.notes) ? null : target.notes,
    );
  }

  private layoutOf(map: PositionMap, of: DbSchema = this.schema!, lines: Route[] = this.routes) {
    return toPositions(of, map, lines);
  }

  // the notes to keep with a change of the schema: without what is gone, null when nothing changes in them
  private notesFor(next: DbSchema, candidate: DbNotes = this.notesDoc) {
    const pruned = pruneNotes(next, candidate);
    return same(pruned, this.notesDoc) ? null : pruned;
  }

  // the positions without the lines of relations which are gone, null when there is nothing to forget
  private forgetRoutes(next: DbSchema) {
    const gone = this.routes.some((route) => !next.relations.some((r) => findRoute([route], r.from, r.to)));
    return gone ? this.layoutOf(this.resolved, next) : null;
  }

  // ================================================================ operations

  private createTable() {
    const { schema: next, name } = addTable(this.schema!);
    const { view } = this;
    // in the top left corner of what is visible now
    const corner = { x: Math.round((40 - view.x) / view.zoom), y: Math.round((40 - view.y) / view.zoom) };
    this.change(next, this.layoutOf({ ...this.resolved, [name]: corner }, next));
  }

  private rename(from: string, to: string) {
    const next = renameTable(this.schema!, from, to);
    const lines = mapRouteRefs(this.routes, (ref) => (ref.table === from ? { ...ref, table: to } : ref));
    const layout = this.layoutOf({ ...this.resolved, [to]: this.resolved[from] }, next, lines);
    if (!this.change(next, layout, this.notesFor(next, renameTableNotes(this.notesDoc, from, to)))) return;
    this.raised = this.raised.map((n) => (n === from ? to : n));
    this.widths[to] = this.widths[from];
  }

  private deleteTable(name: string) {
    const next = removeTable(this.schema!, name);
    if (this.change(next, this.layoutOf(this.resolved, next), this.notesFor(next))) this.selected = null;
  }

  private changeColumn(table: string, column: string, patch: Partial<Column>) {
    const next = updateColumn(this.schema!, table, column, patch);
    const name = patch.name;
    const renamed = name !== undefined && name !== column;
    // renamed: the lines of its relations and its note are kept under the new name
    const is = (ref: ColumnRef) => ref.table === table && ref.column === column;
    const routed = renamed && this.routes.some((route) => is(route.from) || is(route.to));
    const lines = routed ? mapRouteRefs(this.routes, (ref) => (is(ref) ? { ...ref, column: name } : ref)) : null;
    const notes = renamed ? renameColumnNotes(this.notesDoc, table, column, name) : this.notesDoc;
    this.change(next, lines && this.layoutOf(this.resolved, next, lines), this.notesFor(next, notes));
  }

  private deleteColumn(table: string, column: string) {
    const next = removeColumn(this.schema!, table, column);
    if (this.change(next, this.forgetRoutes(next), this.notesFor(next))) this.selected = null;
  }

  private deleteRelation(index: number) {
    const next = removeRelation(this.schema!, index);
    if (this.change(next, this.forgetRoutes(next))) this.selected = null;
  }

  private setPoints(relation: Relation, points: Point[]) {
    const lines = setRoute(this.routes, relation.from, relation.to, points);
    this.change(null, this.layoutOf(this.resolved, this.schema, lines));
  }

  private removePoint(relation: Relation, index: number) {
    const points = findRoute(this.routes, relation.from, relation.to)?.points ?? [];
    this.setPoints(
      relation,
      points.filter((_, j) => j !== index),
    );
  }

  // null removes the note
  private saveNote(table: string, column: string | undefined, note: Note | null) {
    const next = this.notesFor(this.schema!, setNote(this.notesDoc, table, column, note));
    if (next) this.change(null, null, next);
  }

  private openNote(table: string, column?: string) {
    const subject = column === undefined ? table : `${table}.${column}`;
    this.dom.dialog.open(subject, getNote(this.notesDoc, table, column), (note) => this.saveNote(table, column, note));
  }

  // ================================================================ pointer

  private toWorld(view: View, clientX: number, clientY: number): Point {
    const rect = this.dom.viewport.getBoundingClientRect();
    return { x: (clientX - rect.left - view.x) / view.zoom, y: (clientY - rect.top - view.y) / view.zoom };
  }

  private startPan(e: PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return;
    this.selected = null;
    this.update();
    const start = this.view;
    const sx = e.clientX;
    const sy = e.clientY;
    track(
      (ev) => {
        this.view = { ...this.view, x: start.x + ev.clientX - sx, y: start.y + ev.clientY - sy };
        this.update();
      },
      () => {},
    );
  }

  private startTableDrag(e: PointerEvent, name: string) {
    // the pointer went down on a table: the canvas shouldn't move
    e.stopPropagation();
    this.raised = [...this.raised.filter((n) => n !== name), name];
    this.update();
    if (e.button !== 0 || isControl(e.target)) return;

    const start = this.resolved[name];
    const zoom = this.view.zoom;
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;

    const where = (ev: PointerEvent): Point => ({
      x: Math.round(start.x + (ev.clientX - sx) / zoom),
      y: Math.round(start.y + (ev.clientY - sy) / zoom),
    });

    track(
      (ev) => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < DRAG_THRESHOLD) return;
        moved = true;
        this.drag = { name, at: where(ev) };
        this.update();
      },
      (ev) => {
        this.drag = null;
        if (!moved) return this.update();
        const to = where(ev);
        // the points of the lines follow the table
        const lines = shiftRoutes(this.routes, name, { x: to.x - start.x, y: to.y - start.y });
        this.change(null, this.layoutOf({ ...this.resolved, [name]: to }, this.schema, lines));
      },
    );
  }

  private startLink(e: PointerEvent, from: ColumnRef) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const view = this.view;
    this.link = { from, to: this.toWorld(view, e.clientX, e.clientY) };
    this.update();
    track(
      (ev) => {
        this.link = { from, to: this.toWorld(view, ev.clientX, ev.clientY) };
        this.update();
      },
      (ev) => {
        this.link = null;
        this.update();
        const row = this.root.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-dbd-column]");
        if (!row) return;
        const to = { table: row.dataset.dbdTable!, column: row.dataset.dbdColumn! };
        if (to.table === from.table && to.column === from.column) return;
        this.change(addRelation(this.schema!, from, to), null);
      },
    );
  }

  // follows the pointer with the points `make` builds for where the pointer is, keeps them on release
  private dragPoints(e: PointerEvent, relation: Relation, make: (pointer: Point) => Point[]) {
    const view = this.view;
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    const points = (ev: PointerEvent) => make(this.toWorld(view, ev.clientX, ev.clientY));
    track(
      (ev) => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < DRAG_THRESHOLD) return;
        moved = true;
        this.bend = { from: relation.from, to: relation.to, points: points(ev) };
        this.update();
      },
      (ev) => {
        this.bend = null;
        if (moved) this.setPoints(relation, points(ev));
        else this.update();
      },
    );
  }

  // pressing a line selects it, dragging it adds a point where it was grabbed
  private startLineDrag(e: PointerEvent, i: number) {
    e.stopPropagation();
    this.selected = i;
    this.update();
    const line = this.lines.find((l) => l.i === i);
    if (e.button !== 0 || !line) return;
    const points = findRoute(this.routes, line.relation.from, line.relation.to)?.points ?? [];
    const index = nearestSegment(line.segments, this.toWorld(this.view, e.clientX, e.clientY));
    this.dragPoints(e, line.relation, (pointer) => [...points.slice(0, index), pointer, ...points.slice(index)]);
  }

  private startPointDrag(e: PointerEvent, i: number, index: number) {
    e.stopPropagation();
    this.selected = i;
    this.update();
    const relation = this.schema!.relations[i];
    if (!relation) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return this.removePoint(relation, index);
    if (e.button !== 0) return;
    const points = findRoute(this.routes, relation.from, relation.to)?.points ?? [];
    this.dragPoints(e, relation, (pointer) => points.map((point, j) => (j === index ? pointer : point)));
  }

  // dragging the grip of a column: it takes the place of the column the pointer is over, on release it stays there
  private startColumnDrag(e: PointerEvent, tableName: string, from: number) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const count = this.schema!.tables.find((t) => t.name === tableName)?.columns.length ?? 0;
    const top = this.resolved[tableName].y + BORDER + HEADER_H;
    const view = this.view;
    const index = (ev: PointerEvent) =>
      clamp(Math.floor((this.toWorld(view, ev.clientX, ev.clientY).y - top) / ROW_H), 0, count - 1);
    this.sort = { table: tableName, from, to: from };
    this.update();
    track(
      (ev) => {
        this.sort = { table: tableName, from, to: index(ev) };
        this.update();
      },
      (ev) => {
        this.sort = null;
        const to = index(ev);
        if (to !== from) this.change(moveColumn(this.schema!, tableName, from, to), null);
        else this.update();
      },
    );
  }

  // wheel: move the canvas, with ctrl/cmd (and pinch on a touchpad): zoom around the pointer
  private onWheel(e: WheelEvent) {
    // over a tooltip (the one of a long note is scrolled): the wheel is its own, not of the canvas
    const target = origin(e);
    if (target instanceof Element && target.closest("[popover]")) return;
    e.preventDefault();
    const rect = this.dom.viewport.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const v = this.view;
    if (e.ctrlKey || e.metaKey) {
      const zoom = clamp(v.zoom * Math.exp(-e.deltaY * 0.01), ZOOM_MIN, ZOOM_MAX);
      const k = zoom / v.zoom;
      this.view = { zoom, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
    } else {
      this.view = { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY };
    }
    this.update();
  }

  private onKeyDown(e: KeyboardEvent) {
    if (origin(e) instanceof HTMLInputElement) return;
    const { selected } = this;
    if (
      (e.key === "Delete" || e.key === "Backspace") &&
      selected !== null &&
      selected < this.schema!.relations.length
    ) {
      e.preventDefault();
      this.deleteRelation(selected);
    }
    if (e.key === "Escape") {
      this.selected = null;
      this.update();
    }
  }

  // ================================================================ DOM: built once

  private build() {
    const button = (label: string, name: Parameters<typeof icon>[0], onClick: () => void, tip?: string) => {
      const el = h("button", { type: "button" }, icon(name), label && h("span", null, label));
      el.addEventListener("click", onClick);
      if (tip) setTip(el, tip);
      return el;
    };

    // a button opening a menu: both in one shadow root, the browser does the rest (popovertarget)
    const menu = (id: string, label: string, name: Parameters<typeof icon>[0], items: HTMLElement[]) => {
      const list = h("ul", { id, class: "dbd-menu top-left", popover: "auto", "data-popover": "" }, ...items);
      // choosing an item closes the menu
      list.addEventListener("click", (e) => {
        if (e.target instanceof Element && e.target.closest("button")) list.hidePopover();
      });
      const opener = h("button", { type: "button", popovertarget: id }, icon(name), h("span", null, label));
      opener.append(icon("chevron"));
      return [opener, list];
    };

    const item = (label: string, small: string, onClick: () => void, warning?: () => string) => {
      const el = h("button", { type: "button" }, label, h("small", null, small));
      if (warning) el.append(h("small", { class: "dbd-menu-warning" }, `⚠ ${warning()}`));
      el.addEventListener("click", onClick);
      return h("li", null, el);
    };

    const file = h("input", { type: "file", hidden: true, "aria-label": "Files to load" });
    file.addEventListener("change", () => void this.load([...(file.files ?? [])]));
    // opens the file picker of the browser, what was picked comes to load()
    const pick = (accept: string, multiple: boolean) => {
      file.accept = accept;
      file.multiple = multiple;
      // so picking the same file again is a change too
      file.value = "";
      file.click();
    };

    const undo = button("Undo", "undo", () => this.undo(), TIPS.undo);
    const redo = button("Redo", "redo", () => this.redo(), TIPS.redo);
    const zoom = button("100%", "zoom", () => this.fit(1), TIPS.zoom);

    const toolbar = h(
      "div",
      { class: "dbd-toolbar", part: "toolbar" },
      ...menu("save", "Save", "save", [
        item(
          "Separate JSON files",
          "[name]/schema.json, positions.json, notes.json",
          () => this.save("files"),
          filesWarning,
        ),
        item("Zip archive", "[name].zip with the directory [name]/ in it", () => this.save("zip")),
        item("One combined JSON", "[name].json: { schema, positions, notes }", () => this.save("combined")),
      ]),
      ...menu("load", "Load", "load", [
        item("Separate JSON files…", "any of schema.json, positions.json, notes.json", () =>
          pick(".json,application/json", true),
        ),
        item("Zip archive…", "with these files in it", () => pick(".zip,application/zip", false)),
        item("One combined JSON…", "{ schema, positions, notes }", () => pick(".json,application/json", false)),
      ]),
      file,
      undo,
      redo,
      button("Table", "table", () => this.createTable()),
      button("Top left", "corner", () => this.fit(), TIPS.fit),
      zoom,
    );

    const relations = s("svg", { class: "dbd-relations" });
    const controls = h("div", { class: "dbd-layer" });
    const tables = h("div", { class: "dbd-layer" });
    const draft = s("path", { class: "dbd-relation-line dbd-relation-draft" });
    const draftSvg = s("svg", { class: "dbd-relations dbd-relations-top" }, draft);
    const world = h("div", { class: "dbd-world" }, relations, controls, tables, draftSvg);

    const viewport = h("div", { class: "dbd-viewport", tabindex: 0 }, world);
    viewport.addEventListener("pointerdown", (e) => this.startPan(e));
    viewport.addEventListener("keydown", (e) => this.onKeyDown(e));
    // not passive: it has to stop the page from scrolling
    viewport.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });

    const message = h("span");
    const dismiss = h("button", { type: "button", "aria-label": TIPS.dismiss }, icon("close"));
    dismiss.addEventListener("click", () => {
      this.notice = null;
      this.info = null;
      this.update();
    });
    setTip(dismiss, TIPS.dismiss);
    const notice = h("div", { class: "dbd-notice", hidden: true }, message, dismiss);

    const dialog = createNoteDialog();
    const canvas = h("div", { class: "dbd-canvas" }, viewport, toolbar, notice);
    const invalid = h("div", { class: "dbd-invalid", hidden: true });
    // the tooltips of the texts used in many places, one of each for the whole diagram
    const box = h("div", { class: "dbd" }, canvas, invalid, ...sharedTips(), dialog.element);
    this.root.append(box);

    return {
      box,
      canvas,
      invalid,
      viewport,
      world,
      relations,
      controls,
      tables,
      draft,
      draftSvg,
      toolbar,
      dialog,
    };
  }

  // ================================================================ DOM: updated on every change

  // asks for a redraw: many changes in one go are drawn once
  private update() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (this.isConnected) this.render();
    });
  }

  private render() {
    const { dom, schema } = this;
    const problems = Object.entries(this.invalid);
    const broken = problems.length > 0 || !schema;

    dom.canvas.hidden = broken;
    dom.invalid.hidden = !broken || problems.length === 0;
    if (broken) {
      dom.invalid.replaceChildren(
        ...problems.map(([name, issues]) =>
          h(
            "section",
            null,
            h("h2", null, `Invalid ${name}`),
            h("ul", null, ...issues.map((i) => h("li", null, i.path && h("code", null, i.path), ` ${i.message}`))),
          ),
        ),
      );
      return;
    }

    this.resolved = resolvePositions(schema, this.positionsDoc);
    this.routes = readRoutes(this.positionsDoc);
    if (!this.fitted) {
      this.fitted = true;
      const corner = topLeft(this.resolved);
      this.view = { x: this.padding - corner.x, y: this.padding - corner.y, zoom: 1 };
    }
    const { view } = this;

    dom.box.style.cssText = [
      `--dbd-border: ${BORDER}px`,
      `--dbd-header-h: ${HEADER_H}px`,
      `--dbd-row-h: ${ROW_H}px`,
      `--dbd-footer-h: ${FOOTER_H}px`,
      `--dbd-note-max-width: ${cssLength(this.noteWidth)}`,
      `--dbd-note-max-height: ${cssLength(this.noteHeight)}`,
    ].join(";");
    dom.viewport.classList.toggle("dbd-linking", this.link !== null);
    dom.viewport.style.backgroundPosition = `${view.x}px ${view.y}px`;
    dom.viewport.style.backgroundSize = `${GRID * view.zoom}px ${GRID * view.zoom}px`;
    dom.world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;

    // what is drawn: the schema with the column being dragged already at its new place
    const { sort, drag } = this;
    const drawn = sort ? moveColumn(schema, sort.table, sort.from, sort.to) : schema;
    const byName = new Map(drawn.tables.map((table) => [table.name, table]));
    const at = (name: string): Point => (drag?.name === name ? drag.at : this.resolved[name]);
    const span = (name: string) => ({ x: at(name).x, w: this.widths[name] ?? FALLBACK_W });

    // the lines as they are right now: following the table being dragged, with the line being led on top
    let shown = this.routes;
    if (drag) {
      const start = this.resolved[drag.name];
      shown = shiftRoutes(shown, drag.name, { x: drag.at.x - start.x, y: drag.at.y - start.y });
    }
    if (this.bend) shown = setRoute(shown, this.bend.from, this.bend.to, this.bend.points);

    this.lines = schema.relations.flatMap((relation, i) => {
      const a = byName.get(relation.from.table);
      const b = byName.get(relation.to.table);
      if (!a || !b) return [];
      const ay = columnY(a, at(a.name), relation.from.column);
      const by = columnY(b, at(b.name), relation.to.column);
      if (ay === undefined || by === undefined) return [];
      const points = findRoute(shown, relation.from, relation.to)?.points ?? [];
      const [from, to] = sides(span(a.name), ay, span(b.name), by, points);
      return [{ relation, i, points, from, to, segments: routeSegments(from, to, points) }];
    });

    this.renderRelations();
    this.renderTables(drawn, at);
    this.renderDraft(byName, at, span);
    this.renderToolbar();
  }

  private renderRelations() {
    const { dom, lines, selected } = this;
    const keys = lines.map((line) => String(line.i));

    const groups = keyed(dom.relations, keys, (key) => {
      const i = Number(key);
      const hit = s("path", { class: "dbd-relation-hit" });
      hit.addEventListener("pointerdown", (e) => this.startLineDrag(e, i));
      // the points of a line are shown while the pointer is over the line
      const controls = () => dom.controls.querySelector(`[data-key="${key}"]`);
      hit.addEventListener("pointerenter", () => controls()?.classList.add("dbd-hot"));
      hit.addEventListener("pointerleave", () => controls()?.classList.remove("dbd-hot"));
      const line = () => s("path", { class: "dbd-relation-line" });
      return s("g", null, line(), line(), line(), hit);
    });

    // What can be pressed on a line. Html, not svg: a tooltip can't be anchored to an svg element
    const boxes = keyed(dom.controls, keys, () => h("div", { class: "dbd-relation-controls" }));

    lines.forEach((line, n) => {
      const { relation, i, points, from, to, segments } = line;
      const isSelected = selected === i;
      const d = segmentsPath(segments);
      const [curve, mark1, mark2, hit] = groups[n].children;
      attr(groups[n], "class", `dbd-relation${isSelected ? " dbd-selected" : ""}`);
      attr(curve, "d", d);
      attr(mark1, "d", endMark(from, relation.kind === "one-to-one" ? "one" : "many"));
      attr(mark2, "d", endMark(to, "one"));
      attr(hit, "d", d);

      const box = boxes[n];
      const waypoints =
        box.querySelector(".dbd-waypoints") ?? box.appendChild(h("div", { class: "dbd-layer dbd-waypoints" }));
      const dots = keyed(
        waypoints,
        points.map((_, j) => String(j)),
        (key) => {
          const j = Number(key);
          const dot = h("span", { class: "dbd-waypoint" });
          dot.addEventListener("pointerdown", (e) => this.startPointDrag(e, i, j));
          dot.addEventListener("dblclick", () => {
            const current = this.schema?.relations[i];
            if (current) this.removePoint(current, j);
          });
          dot.addEventListener("contextmenu", (e) => e.preventDefault());
          setTip(dot, TIPS.point);
          return dot;
        },
      );
      dots.forEach((dot, j) => {
        dot.classList.toggle("dbd-on", isSelected);
        dot.style.left = `${points[j].x}px`;
        dot.style.top = `${points[j].y}px`;
      });

      // name and buttons of the selected line: above it, not on it, the line under them stays free to be grabbed
      let bar = box.querySelector<HTMLElement>(".dbd-relation-bar");
      if (!isSelected || this.bend) {
        bar?.remove();
        return;
      }
      if (!bar) {
        const label = h("span", { class: "dbd-relation-label" });
        setTip(label, TIPS.relation);
        const reset = h(
          "button",
          { type: "button", class: "dbd-relation-button dbd-relation-reset", "aria-label": TIPS.straighten },
          icon("reset"),
        );
        reset.addEventListener("click", () => {
          const current = this.schema?.relations[i];
          if (current) this.setPoints(current, []);
        });
        setTip(reset, TIPS.straighten);
        const remove = h(
          "button",
          { type: "button", class: "dbd-relation-button dbd-relation-remove", "aria-label": TIPS.removeRelation },
          icon("close"),
        );
        remove.addEventListener("click", () => this.deleteRelation(i));
        setTip(remove, TIPS.removeRelation);
        bar = h("div", { class: "dbd-relation-bar" }, label, reset, remove);
        bar.addEventListener("pointerdown", (e) => e.stopPropagation());
        box.append(bar);
      }
      const middle = segmentsMiddle(segments);
      bar.style.left = `${middle.x}px`;
      bar.style.top = `${middle.y - 22}px`;
      const name = relation.name ? `${relation.name}: ` : "";
      text(
        bar.children[0],
        `${name}${relation.from.table}.${relation.from.column} → ${relation.to.table}.${relation.to.column}`,
      );
      (bar.children[1] as HTMLElement).hidden = points.length === 0;
    });
  }

  private renderTables(drawn: DbSchema, at: (name: string) => Point) {
    const { dom, drag, sort } = this;
    const schema = this.schema!;
    const palette = tableColors(schema);
    const renderTable = this.tableRenderer ?? defaultRenderTable;
    const renderRow = this.rowRenderer ?? defaultRenderRow;

    const elements = keyed(
      dom.tables,
      drawn.tables.map((table) => table.name),
      (name) => {
        const el = h("div", { "data-dbd-box": name, part: "table" });
        el.addEventListener("pointerdown", (e) => this.startTableDrag(e, name));
        this.rowsOf.set(el, h("div", { class: "dbd-rows" }));
        this.observer.observe(el);
        return el;
      },
    );

    drawn.tables.forEach((base, n) => {
      const table = base as TableOf<T>;
      const name = table.name;
      const el = elements[n];
      const rows = this.rowsOf.get(el)!;
      const dragging = drag?.name === name;
      const tableNotes = Object.hasOwn(this.notesDoc.tables, name) ? this.notesDoc.tables[name] : undefined;

      attr(el, "class", `dbd-table${dragging ? " dbd-dragging" : ""}`);
      el.style.left = `${at(name).x}px`;
      el.style.top = `${at(name).y}px`;
      el.style.zIndex = String(this.raised.indexOf(name) + 1);

      const columns = table.columns as ColumnOf<T>[];
      const rowElements = keyed(
        rows,
        columns.map((column) => column.name),
        (column) => h("div", { "data-dbd-table": name, "data-dbd-column": column, part: "row" }),
      );
      columns.forEach((column, index) => {
        const sorting = sort?.table === name && sort.to === index;
        attr(rowElements[index], "class", `dbd-row${sorting ? " dbd-sorting" : ""}`);
        const props: RowProps<T> = {
          table,
          column,
          index,
          meta: column.meta,
          note:
            tableNotes?.columns && Object.hasOwn(tableNotes.columns, column.name)
              ? tableNotes.columns[column.name]
              : undefined,
          sorting,
          onUpdate: (patch) => this.changeColumn(name, column.name, patch as Partial<Column>),
          onMeta: (meta) => this.changeColumn(name, column.name, { meta }),
          onRemove: () => this.deleteColumn(name, column.name),
          onNote: () => this.openNote(name, column.name),
          onStartLink: (e) => this.startLink(e, { table: name, column: column.name }),
          onStartSort: (e) => this.startColumnDrag(e, name, index),
        };
        renderRow(props, rowElements[index]);
      });

      const props: TableProps<T> = {
        table,
        meta: table.meta,
        note: tableNotes?.note,
        at: at(name),
        dragging,
        palette,
        rows,
        onRename: (to) => this.rename(name, to),
        onColor: (color) => this.change(setTableColor(schema, name, color), null),
        onMeta: (meta) => this.change(setTableMeta(schema, name, meta), null),
        onRemove: () => this.deleteTable(name),
        onAddColumn: () => this.change(addColumn(schema, name), null),
        onNote: () => this.openNote(name),
      };
      renderTable(props, el);
    });
  }

  // the line being drawn leaves the side of the table the pointer is on and ends under the pointer
  private renderDraft(
    byName: Map<string, DbSchema["tables"][number]>,
    at: (name: string) => Point,
    span: (name: string) => { x: number; w: number },
  ) {
    const { link, dom } = this;
    const table = link && byName.get(link.from.table);
    const y = link && table ? columnY(table, at(link.from.table), link.from.column) : undefined;
    dom.draftSvg.style.display = y === undefined ? "none" : "";
    if (!link || y === undefined) return;
    const box = span(link.from.table);
    const right = link.to.x >= box.x + box.w / 2;
    const from: Anchor = { x: right ? box.x + box.w : box.x, y, dir: right ? 1 : -1 };
    const dir = right ? -1 : 1;
    const to: Anchor = { x: link.to.x - dir * STUB, y: link.to.y, dir };
    attr(dom.draft, "d", `${endMark(from, "many")} ${segmentsPath(routeSegments(from, to))}`);
  }

  private renderToolbar() {
    const { dom } = this;
    // save, menu, load, menu, file, then: undo, redo, table, fit, zoom
    const buttons = [...dom.toolbar.querySelectorAll<HTMLButtonElement>(":scope > button")];
    const [, , undo, redo, , , zoom] = buttons;
    undo.disabled = this.history.undo.length === 0;
    redo.disabled = this.history.redo.length === 0;
    text(zoom.querySelector("span")!, `${Math.round(this.view.zoom * 100)}%`);

    const message = this.notice ?? this.info;
    const notice = dom.canvas.querySelector<HTMLElement>(".dbd-notice")!;
    notice.hidden = message === null;
    notice.classList.toggle("dbd-info", this.notice === null);
    notice.setAttribute("role", this.notice === null ? "status" : "alert");
    text(notice.children[0], message ?? "");
  }
}
