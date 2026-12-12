/**
 * Everything about the third JSON document of <db-diagram>, DbNotes (spec: ./schema.ts): one optional note
 * for each table and for each column, each in the shape { type, note }.
 *
 * Pure functions: DbNotes in, new DbNotes out, the input is never mutated. Tables and columns are referred
 * to by name, like everywhere else, so the functions for renaming are here too.
 *
 *   getNote(notes, "users")                  note of the table, undefined when there is none
 *   getNote(notes, "users", "email")         note of the column
 *   setNote(notes, "users", "email", note)   null removes the note
 *   pruneNotes(schema, notes)                without notes of tables and columns which don't exist: what is emitted
 */

import type { DbNotes, DbSchema, Note, TableNotes } from "./schema.ts";

export const EMPTY_NOTES: DbNotes = { version: 1, tables: {} };

export function getNote(notes: DbNotes, table: string, column?: string): Note | undefined {
  const entry = Object.hasOwn(notes.tables, table) ? notes.tables[table] : undefined;
  if (!entry) return undefined;
  if (column === undefined) return entry.note;
  return entry.columns && Object.hasOwn(entry.columns, column) ? entry.columns[column] : undefined;
}

// an entry of a table without anything in it is not kept
const withTable = (notes: DbNotes, table: string, entry: TableNotes): DbNotes => {
  const tables = { ...notes.tables };
  const next: TableNotes = {};
  if (entry.note) next.note = entry.note;
  if (entry.columns && Object.keys(entry.columns).length) next.columns = entry.columns;
  if (Object.keys(next).length) tables[table] = next;
  else delete tables[table];
  return { ...notes, tables };
};

export function setNote(notes: DbNotes, table: string, column: string | undefined, note: Note | null): DbNotes {
  const entry: TableNotes = { ...(Object.hasOwn(notes.tables, table) ? notes.tables[table] : {}) };
  if (column === undefined) {
    if (note) entry.note = note;
    else delete entry.note;
  } else {
    const columns = { ...entry.columns };
    if (note) columns[column] = note;
    else delete columns[column];
    entry.columns = columns;
  }
  return withTable(notes, table, entry);
}

export function renameTableNotes(notes: DbNotes, from: string, to: string): DbNotes {
  if (!Object.hasOwn(notes.tables, from)) return notes;
  const tables = { ...notes.tables, [to]: notes.tables[from] };
  delete tables[from];
  return { ...notes, tables };
}

export function renameColumnNotes(notes: DbNotes, table: string, from: string, to: string): DbNotes {
  const note = getNote(notes, table, from);
  if (!note) return notes;
  return setNote(setNote(notes, table, from, null), table, to, note);
}

/**
 * The document to emit: only notes of tables and columns existing in the schema, in the order of the schema.
 */
export function pruneNotes(schema: DbSchema, notes: DbNotes): DbNotes {
  let next: DbNotes = { version: 1, tables: {} };
  for (const table of schema.tables) {
    const note = getNote(notes, table.name);
    if (note) next = setNote(next, table.name, undefined, note);
    for (const column of table.columns) {
      const columnNote = getNote(notes, table.name, column.name);
      if (columnNote) next = setNote(next, table.name, column.name, columnNote);
    }
  }
  return next;
}
