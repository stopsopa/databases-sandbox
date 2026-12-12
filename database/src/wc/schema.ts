/**
 * Specification of the three JSON documents which drive <db-diagram> and the validators of them.
 *
 *   1. DbSchema    - structure: tables, their columns and relations between columns
 *   2. DbPositions - layout: top left corner of every table on the canvas and the points the lines of
 *                    relations are led through
 *
 *   3. DbNotes     - notes: one optional note { type, note } for each table and for each column
 *
 * They are deliberately separate documents: structure is the thing worth reviewing and versioning,
 * positions are noise which changes on every drag, notes are a commentary which doesn't belong to the database.
 *
 * Tables are identified by name, columns by name inside of a table. Relations and positions refer to them by
 * these names, there are no artificial ids, so the JSON stays writable by hand.
 *
 * The types below are the specification, validateSchema() / validatePositions() / validateNotes() check unknown data
 * (parsed JSON) against it at runtime and return every problem found with its path:
 *
 *   const result = validateSchema(JSON.parse(text));
 *   if (result.ok) {
 *     result.value; // DbSchema
 *   } else {
 *     result.issues; // [{ path: "relations[0].to.column", message: `column "idd" doesn't exist in table "users"` }]
 *   }
 *
 *   const schema = assertSchema(JSON.parse(text)); // the same, but throws listing all issues
 *
 * Besides the shape, validateSchema() checks the integrity: unique names of tables and columns, relations
 * pointing to existing columns, no duplicated relations. Unknown keys are reported (catches typos), the place
 * for data of your own is `meta` of a table and of a column.
 *
 * No dependencies and only erasable TypeScript syntax: this module is imported by the browser code and
 * by node directly (api.ts), keep it that way.
 */

export const VERSION = 1;

export const RELATION_KINDS = ["many-to-one", "one-to-one"] as const;
export const REFERENTIAL_ACTIONS = ["cascade", "restrict", "set null", "no action"] as const;

export type RelationKind = (typeof RELATION_KINDS)[number];
export type ReferentialAction = (typeof REFERENTIAL_ACTIONS)[number];

// M: the type of the metadata, see `meta`
export type Column<M = unknown> = {
  // unique inside of the table
  name: string;
  // free text, as you would write it in SQL: "int", "varchar(255)", "decimal(10,2)"
  type: string;
  // default: false
  primaryKey?: boolean;
  // default: false (NOT NULL)
  nullable?: boolean;
  // default: false
  unique?: boolean;
  // default: false
  autoIncrement?: boolean;
  // DEFAULT of the column, independent from the other flags. default: no default value.
  // null is a value too (DEFAULT NULL), it is not the same as the key missing
  default?: string | number | boolean | null;
  comment?: string;
  // Metadata: anything the application using the diagram wants to keep with the column, any JSON value.
  // The diagram doesn't read it and doesn't validate what is in it, it only carries it along (through every
  // change, undo, save and load) and gives it to the function rendering the row. Its type is the type
  // parameter, see ./types.ts
  meta?: M;
};

// TM: the type of the metadata of the table, CM: of its columns
export type Table<TM = unknown, CM = unknown> = {
  // unique in the schema
  name: string;
  columns: Column<CM>[];
  comment?: string;
  // any css color, accent of the header of the table
  color?: string;
  // metadata of the table, the same as Column.meta
  meta?: TM;
};

export type ColumnRef = {
  table: string;
  column: string;
};

export type Relation = {
  // the column holding the foreign key
  from: ColumnRef;
  // the column it references
  to: ColumnRef;
  // name of the constraint
  name?: string;
  // default: "many-to-one" (many rows of "from" point to one row of "to")
  kind?: RelationKind;
  onDelete?: ReferentialAction;
  onUpdate?: ReferentialAction;
};

// TM, CM: the types of the metadata of tables and of columns
export type DbSchema<TM = unknown, CM = unknown> = {
  // optional link to a JSON Schema for editors, ignored
  $schema?: string;
  version: typeof VERSION;
  tables: Table<TM, CM>[];
  relations: Relation[];
};

export type Point = {
  x: number;
  y: number;
};

// The line of one relation led by hand. It lives in the position of the table holding the foreign key
// (the "from" side of the relation), so `column` is a column of that table.
export type Bezier = {
  column: string;
  // the referenced column, together with `column` it says which relation it is
  to: ColumnRef;
  // points the line goes through on its way from `column` to `to`, in this order, in pixels of the canvas
  // (the same space as x and y of tables). The curve between them is calculated.
  points: Point[];
};

export type TablePosition = Point & {
  // default: none, every line of this table takes the shortest way
  bezier?: Bezier[];
};

export type DbPositions = {
  $schema?: string;
  version: typeof VERSION;
  // name of the table -> top left corner of it, in pixels of the canvas (zoom 1). Negative values are fine.
  // Tables missing here are laid out by the component (cascade), names of not existing tables are ignored,
  // the same goes for `bezier` of relations which don't exist.
  tables: Record<string, TablePosition>;
};

// what the dialog of a note offers as its type: how the text of the note is meant to be read
export const NOTE_TYPES = ["markdown", "text"] as const;

export type Note = {
  // how the text is meant to be read. The UI offers NOTE_TYPES, the spec accepts any string
  type: string;
  // the text of the note
  note: string;
};

export type TableNotes = {
  // note of the table itself
  note?: Note;
  // name of the column -> its note
  columns?: Record<string, Note>;
};

export type DbNotes = {
  $schema?: string;
  version: typeof VERSION;
  // name of the table -> its notes. Tables and columns without a note are not listed,
  // names of not existing tables and columns are ignored.
  tables: Record<string, TableNotes>;
};

export type Issue = {
  // where in the document: "tables[2].columns[0].name", empty string for the document itself
  path: string;
  message: string;
};

export type Result<T> = { ok: true; value: T } | { ok: false; issues: Issue[] };

const th = (msg: string) => new Error(`src/wc/schema.ts error: ${msg}`);

export const formatIssue = (issue: Issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message);

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);

const describe = (value: unknown) => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
};

/**
 * Small set of checks sharing one list of issues. Every check returns true when the value is fine,
 * so the caller knows if it is safe to look deeper.
 */
function checker() {
  const issues: Issue[] = [];

  const add = (path: string, message: string) => {
    issues.push({ path, message });
    return false;
  };

  const join = (path: string, key: string) => (path ? `${path}.${key}` : key);

  const object = (value: unknown, path: string, allowed: string[]): value is Obj => {
    if (!isObject(value)) return add(path, `expected object, got ${describe(value)}`);
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) add(join(path, key), `unknown key, allowed: ${allowed.join(", ")}`);
    }
    return true;
  };

  const present = (obj: Obj, key: string, path: string, optional: boolean) => {
    if (obj[key] !== undefined) return true;
    if (!optional) add(join(path, key), "is required");
    return false;
  };

  const string = (obj: Obj, key: string, path: string, optional = false) => {
    if (!present(obj, key, path, optional)) return false;
    const value = obj[key];
    if (typeof value !== "string") return add(join(path, key), `expected string, got ${describe(value)}`);
    return true;
  };

  // string which is used as an identifier: not empty, no whitespace around
  const name = (obj: Obj, key: string, path: string) => {
    if (!string(obj, key, path)) return false;
    const value = obj[key] as string;
    if (value === "") return add(join(path, key), "can't be empty");
    if (value !== value.trim()) return add(join(path, key), "can't start or end with whitespace");
    return true;
  };

  const boolean = (obj: Obj, key: string, path: string) => {
    if (!present(obj, key, path, true)) return false;
    if (typeof obj[key] !== "boolean") return add(join(path, key), `expected boolean, got ${describe(obj[key])}`);
    return true;
  };

  const number = (obj: Obj, key: string, path: string) => {
    if (!present(obj, key, path, false)) return false;
    const value = obj[key];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return add(join(path, key), `expected finite number, got ${describe(value)}`);
    }
    return true;
  };

  const oneOf = (obj: Obj, key: string, path: string, values: readonly string[]) => {
    if (!present(obj, key, path, true)) return false;
    if (!values.includes(obj[key] as string)) {
      return add(join(path, key), `expected one of: ${values.map((v) => `"${v}"`).join(", ")}`);
    }
    return true;
  };

  const array = (obj: Obj, key: string, path: string): unknown[] | undefined => {
    if (!present(obj, key, path, false)) return undefined;
    const value = obj[key];
    if (!Array.isArray(value)) {
      add(join(path, key), `expected array, got ${describe(value)}`);
      return undefined;
    }
    return value;
  };

  const version = (obj: Obj, path: string) => {
    if (!present(obj, "version", path, false)) return false;
    if (obj.version !== VERSION) return add(join(path, "version"), `expected ${VERSION}`);
    return true;
  };

  return { issues, add, object, string, name, boolean, number, oneOf, array, version };
}

// "meta" is allowed and that is all what is checked about it: its content belongs to the application
const COLUMN_KEYS = ["name", "type", "primaryKey", "nullable", "unique", "autoIncrement", "default", "comment", "meta"];
const TABLE_KEYS = ["name", "columns", "comment", "color", "meta"];
const RELATION_KEYS = ["from", "to", "name", "kind", "onDelete", "onUpdate"];

export function validateSchema(input: unknown): Result<DbSchema> {
  const c = checker();

  if (!c.object(input, "", ["$schema", "version", "tables", "relations"])) return { ok: false, issues: c.issues };

  c.string(input, "$schema", "", true);
  c.version(input, "");

  // table name -> names of its columns, only of what is valid enough to be referred to
  const known = new Map<string, Set<string>>();

  c.array(input, "tables", "")?.forEach((table, t) => {
    const path = `tables[${t}]`;
    if (!c.object(table, path, TABLE_KEYS)) return;

    c.string(table, "comment", path, true);
    c.string(table, "color", path, true);

    const columns = new Set<string>();

    if (c.name(table, "name", path)) {
      const name = table.name as string;
      if (known.has(name)) c.add(`${path}.name`, `duplicated table "${name}"`);
      else known.set(name, columns);
    }

    c.array(table, "columns", path)?.forEach((column, i) => {
      const cpath = `${path}.columns[${i}]`;
      if (!c.object(column, cpath, COLUMN_KEYS)) return;

      if (c.name(column, "name", cpath)) {
        const name = column.name as string;
        if (columns.has(name)) c.add(`${cpath}.name`, `duplicated column "${name}"`);
        else columns.add(name);
      }
      c.string(column, "type", cpath);
      c.boolean(column, "primaryKey", cpath);
      c.boolean(column, "nullable", cpath);
      c.boolean(column, "unique", cpath);
      c.boolean(column, "autoIncrement", cpath);
      c.string(column, "comment", cpath, true);

      const def = column.default;
      if (def !== undefined && def !== null && !["string", "number", "boolean"].includes(typeof def)) {
        c.add(`${cpath}.default`, `expected string, number, boolean or null, got ${describe(def)}`);
      }
    });
  });

  // returns "table.column" when the reference is valid
  const ref = (relation: Obj, key: "from" | "to", path: string) => {
    const value = relation[key];
    const rpath = `${path}.${key}`;
    if (value === undefined) return void c.add(rpath, "is required");
    if (!c.object(value, rpath, ["table", "column"])) return;
    const fine = [c.name(value, "table", rpath), c.name(value, "column", rpath)].every(Boolean);
    if (!fine) return;

    const table = value.table as string;
    const column = value.column as string;
    const columns = known.get(table);
    if (!columns) return void c.add(`${rpath}.table`, `table "${table}" doesn't exist`);
    if (!columns.has(column)) {
      return void c.add(`${rpath}.column`, `column "${column}" doesn't exist in table "${table}"`);
    }
    return `${table}.${column}`;
  };

  const seen = new Set<string>();

  c.array(input, "relations", "")?.forEach((relation, i) => {
    const path = `relations[${i}]`;
    if (!c.object(relation, path, RELATION_KEYS)) return;

    c.string(relation, "name", path, true);
    c.oneOf(relation, "kind", path, RELATION_KINDS);
    c.oneOf(relation, "onDelete", path, REFERENTIAL_ACTIONS);
    c.oneOf(relation, "onUpdate", path, REFERENTIAL_ACTIONS);

    const from = ref(relation, "from", path);
    const to = ref(relation, "to", path);
    if (!from || !to) return;

    if (from === to) return void c.add(path, `column ${from} can't reference itself`);

    const id = `${from} -> ${to}`;
    if (seen.has(id)) return void c.add(path, `duplicated relation ${id}`);
    seen.add(id);
  });

  return c.issues.length ? { ok: false, issues: c.issues } : { ok: true, value: input as DbSchema };
}

export function validatePositions(input: unknown): Result<DbPositions> {
  const c = checker();

  if (!c.object(input, "", ["$schema", "version", "tables"])) return { ok: false, issues: c.issues };

  c.string(input, "$schema", "", true);
  c.version(input, "");

  const tables = input.tables;

  if (tables === undefined) {
    c.add("tables", "is required");
  } else if (!isObject(tables)) {
    c.add("tables", `expected object, got ${describe(tables)}`);
  } else {
    for (const [name, point] of Object.entries(tables)) {
      // JSON.stringify keeps the name readable also when it has dots or spaces in it
      const path = `tables[${JSON.stringify(name)}]`;
      if (!c.object(point, path, ["x", "y", "bezier"])) continue;
      c.number(point, "x", path);
      c.number(point, "y", path);
      if (point.bezier === undefined) continue;

      c.array(point, "bezier", path)?.forEach((bezier, b) => {
        const bpath = `${path}.bezier[${b}]`;
        if (!c.object(bezier, bpath, ["column", "to", "points"])) return;
        c.name(bezier, "column", bpath);
        if (bezier.to === undefined) c.add(`${bpath}.to`, "is required");
        else if (c.object(bezier.to, `${bpath}.to`, ["table", "column"])) {
          c.name(bezier.to, "table", `${bpath}.to`);
          c.name(bezier.to, "column", `${bpath}.to`);
        }
        c.array(bezier, "points", bpath)?.forEach((p, i) => {
          const ppath = `${bpath}.points[${i}]`;
          if (!c.object(p, ppath, ["x", "y"])) return;
          c.number(p, "x", ppath);
          c.number(p, "y", ppath);
        });
      });
    }
  }

  return c.issues.length ? { ok: false, issues: c.issues } : { ok: true, value: input as DbPositions };
}

export function validateNotes(input: unknown): Result<DbNotes> {
  const c = checker();

  if (!c.object(input, "", ["$schema", "version", "tables"])) return { ok: false, issues: c.issues };

  c.string(input, "$schema", "", true);
  c.version(input, "");

  const note = (value: unknown, path: string) => {
    if (!c.object(value, path, ["type", "note"])) return;
    c.string(value, "type", path);
    c.string(value, "note", path);
  };

  const tables = input.tables;

  if (tables === undefined) {
    c.add("tables", "is required");
  } else if (!isObject(tables)) {
    c.add("tables", `expected object, got ${describe(tables)}`);
  } else {
    for (const [name, entry] of Object.entries(tables)) {
      const path = `tables[${JSON.stringify(name)}]`;
      if (!c.object(entry, path, ["note", "columns"])) continue;
      if (entry.note !== undefined) note(entry.note, `${path}.note`);
      if (entry.columns === undefined) continue;
      if (!isObject(entry.columns)) {
        c.add(`${path}.columns`, `expected object, got ${describe(entry.columns)}`);
        continue;
      }
      for (const [column, value] of Object.entries(entry.columns)) {
        note(value, `${path}.columns[${JSON.stringify(column)}]`);
      }
    }
  }

  return c.issues.length ? { ok: false, issues: c.issues } : { ok: true, value: input as DbNotes };
}

function assert<T>(what: string, result: Result<T>): T {
  if (result.ok) return result.value;
  throw th(`invalid ${what}:\n${result.issues.map((issue) => `  ${formatIssue(issue)}`).join("\n")}`);
}

export const assertSchema = (input: unknown) => assert("schema", validateSchema(input));

export const assertPositions = (input: unknown) => assert("positions", validatePositions(input));

export const assertNotes = (input: unknown) => assert("notes", validateNotes(input));
