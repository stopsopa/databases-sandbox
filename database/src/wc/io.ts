/**
 * Saving the documents of <db-diagram> to files of the user and loading them back, all in the browser.
 *
 * Three formats, the same for both directions:
 *
 *   "files"     separate files in a directory: <name>/schema.json, <name>/positions.json, <name>/notes.json
 *   "zip"       one archive <name>.zip with that directory in it
 *   "combined"  one JSON file <name>.json: { "schema": ..., "positions": ..., "notes": ... }
 *
 *   saveDocuments(documents, "zip", generateName());    // see saveDocuments() for what <name> becomes
 *   const { documents, errors } = await readFiles(files);  // files: File[] picked by the user
 *
 * readFiles() doesn't have to be told the format: an archive is recognised by its content, a JSON by its shape
 * (the combined one has no "tables"), a single document by the name of its file (schema / positions / notes
 * in it) and, when the name says nothing, by what its "tables" look like. So it takes any mix: one zip, one
 * combined file, one to three separate files, also only some of the documents (only positions.json).
 * Every document is validated (./schema.ts): with any error nothing should be loaded, the caller decides.
 */

import { formatIssue, validateNotes, validatePositions, validateSchema } from "./schema.ts";
import type { DbNotes, DbPositions, DbSchema, Result } from "./schema.ts";
import { unzip, zip } from "./zip.ts";

export type Documents = { schema: DbSchema; positions: DbPositions; notes: DbNotes };

export type Format = "files" | "zip" | "combined";

type Kind = keyof Documents;

const KINDS: Kind[] = ["schema", "positions", "notes"];

const VALIDATORS: { [K in Kind]: (input: unknown) => Result<Documents[K]> } = {
  schema: validateSchema,
  positions: validatePositions,
  notes: validateNotes,
};

const pretty = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // the download has already started, the browser keeps what it needs
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const json = (text: string) => new Blob([text], { type: "application/json" });

/**
 * The default of the property generateName of <db-diagram>: the name given to what is saved, a new one for each save.
 * For example 2026_12_11_21_30_05_default_project_name
 */
export function defaultGenerateName(): string {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  const timestamp = [
    now.getFullYear(),
    two(now.getMonth() + 1),
    two(now.getDate()),
    two(now.getHours()),
    two(now.getMinutes()),
    two(now.getSeconds()),
  ].join("_");
  return `${timestamp}_default_project_name`;
}

// the name is used as a name of a file and of a directory: nothing what a file system refuses
const safeName = (name: string) => name.replace(/[\\/:*?"<>|]/g, "_").trim() || defaultGenerateName();

// File System Access API: only in Chromium browsers, and not in the types of TypeScript
type DirectoryPicker = (options?: { mode?: "read" | "readwrite" }) => Promise<FileSystemDirectoryHandle>;

const directoryPicker = () => (window as unknown as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;

/**
 * What the browser is going to ask the user when saving separate files (format "files"), to warn about it
 * before it happens. It depends on what the browser can do, see saveDocuments().
 */
export function filesWarning(): string {
  if (directoryPicker()) return "The browser will ask you to pick a folder and to allow this page to save files in it";
  const instead = "Three files [name]__schema.json... will be downloaded instead, the browser might ask to allow it";
  // the picker exists only in a secure context: https, or http://localhost
  if (!window.isSecureContext) {
    return `A folder can't be created: this page is not opened over https or localhost. ${instead}`;
  }
  return `This browser can't create a folder (Chrome and Edge can). ${instead}`;
}

/**
 * name: what generateName() returned. One file is named with it, several files go to a directory named with it:
 *
 *   "combined"  <name>.json
 *   "zip"       <name>.zip, inside: <name>/schema.json, <name>/positions.json, <name>/notes.json
 *   "files"     <name>/schema.json, <name>/positions.json, <name>/notes.json
 *
 * A page can't create a directory by downloading, so for "files" the user is asked to pick a directory
 * (showDirectoryPicker, Chromium browsers) and <name>/ is created in it. Where that is not possible (Firefox,
 * Safari) the three files are downloaded one after another with the name as a prefix: <name>__schema.json...
 * (the browser may ask once if the page is allowed to download several files).
 *
 * Returns what to tell the user about where it went, undefined when a plain download says it all,
 * null when the user cancelled picking the directory.
 */
export async function saveDocuments(documents: Documents, format: Format, name: string) {
  const base = safeName(name);

  if (format === "combined") return void download(`${base}.json`, json(pretty(documents)));

  const files = KINDS.map((kind) => ({ name: `${kind}.json`, text: pretty(documents[kind]) }));

  if (format === "zip") {
    const encoder = new TextEncoder();
    const entries = files.map((file) => ({ name: `${base}/${file.name}`, data: encoder.encode(file.text) }));
    return void download(`${base}.zip`, await zip(entries));
  }

  const picker = directoryPicker();

  if (!picker) {
    for (const file of files) download(`${base}__${file.name}`, json(file.text));
    return `No directory was created (see the warning in the menu): downloaded as ${base}__schema.json, ...`;
  }

  let parent: FileSystemDirectoryHandle;
  try {
    parent = await picker.call(window, { mode: "readwrite" });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return null;
    throw e;
  }
  const directory = await parent.getDirectoryHandle(base, { create: true });
  for (const file of files) {
    const handle = await directory.getFileHandle(file.name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(file.text);
    await writable.close();
  }
  return `Saved ${files.map((file) => file.name).join(", ")} to ${parent.name}/${base}/`;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// which document it is: by the name of the file first, by the look of "tables" when the name says nothing
function kindOf(name: string, value: Record<string, unknown>): Kind | undefined {
  const base = (name.split("/").pop() ?? name).toLowerCase();
  const named = KINDS.filter((kind) => base.includes(kind));
  if (named.length === 1) return named[0];

  const tables = value.tables;
  if (Array.isArray(tables)) return "schema";
  if (!isObject(tables)) return undefined;
  const entries = Object.values(tables).filter(isObject);
  if (entries.some((entry) => "x" in entry || "y" in entry)) return "positions";
  if (entries.some((entry) => "note" in entry || "columns" in entry)) return "notes";
  return undefined;
}

export async function readFiles(files: File[]): Promise<{ documents: Partial<Documents>; errors: string[] }> {
  const documents: Partial<Documents> = {};
  const errors: string[] = [];

  const take = <K extends Kind>(kind: K, value: unknown, from: string) => {
    if (documents[kind]) return void errors.push(`${from}: ${kind} was given more than once`);
    const result = VALIDATORS[kind](value);
    if (result.ok) documents[kind] = result.value;
    else errors.push(`${from}: invalid ${kind}: ${result.issues.map(formatIssue).join(", ")}`);
  };

  const takeJson = (name: string, text: string) => {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (e) {
      return void errors.push(`${name}: not a valid JSON: ${(e as Error).message}`);
    }
    if (!isObject(value)) return void errors.push(`${name}: expected a JSON object`);

    // the combined format: the documents are under their names
    if (!("tables" in value) && KINDS.some((kind) => kind in value)) {
      for (const kind of KINDS) {
        if (value[kind] !== undefined && value[kind] !== null) take(kind, value[kind], `${name} (${kind})`);
      }
      return;
    }

    const kind = kindOf(name, value);
    if (kind) take(kind, value, name);
    else errors.push(`${name}: can't tell if it is a schema, positions or notes (name the file after what it is)`);
  };

  for (const file of files) {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    // "PK": every zip starts with it
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      takeJson(file.name, new TextDecoder().decode(bytes));
      continue;
    }
    try {
      // an archive made by another tool can carry more than our files (__MACOSX, .DS_Store...)
      const inside = (await unzip(buffer)).filter(
        (entry) => entry.name.toLowerCase().endsWith(".json") && !entry.name.startsWith("__MACOSX/"),
      );
      if (!inside.length) errors.push(`${file.name}: no .json file in the archive`);
      for (const entry of inside) takeJson(`${file.name}/${entry.name}`, new TextDecoder().decode(entry.data));
    } catch (e) {
      errors.push(`${file.name}: ${(e as Error).message}`);
    }
  }

  if (!errors.length && !KINDS.some((kind) => documents[kind])) errors.push("nothing to load was found");

  return { documents, errors };
}
