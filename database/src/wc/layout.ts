/**
 * Geometry of <db-diagram>: pure functions, no DOM.
 *
 *   - resolvePositions(): where every table is. Takes what DbPositions says and lays out the tables which
 *     are not mentioned there in a cascade (each one step right and down from the previous one, so the header
 *     of every table, which is the handle to drag it, stays uncovered).
 *   - topLeft(): top left corner of the rectangle containing all tables, the point the canvas is aligned to
 *     after loading.
 *   - routes: the points the line of a relation was led through by hand. In DbPositions they are kept in
 *     `bezier` of the table holding the foreign key, here they are a flat list (readRoutes() / toPositions()).
 *     shiftRoutes() is what makes them follow a table being moved.
 *   - sides(), routeSegments()...: the line of a relation. From each column a straight stub of STUB pixels
 *     sticks out of the table, the curve runs between the ends of the two stubs through the points of the route.
 *
 * Heights of the parts of a table are constants shared with the css (db-diagram.ts passes them as css
 * variables), thanks to that the vertical position of a column is known without measuring the DOM.
 * Only the width of a table is measured.
 */

import type { ColumnRef, DbPositions, DbSchema, Point, Table, TablePosition } from "./schema.ts";

export const BORDER = 1;
export const HEADER_H = 34;
export const ROW_H = 26;
export const FOOTER_H = 24;

// used until the real width of a table is measured
export const FALLBACK_W = 220;

// one step of the cascade: exactly the header, so it is fully visible above the next table
const CASCADE_STEP = HEADER_H;
// after that many tables the cascade starts again from the top, shifted right
const CASCADE_ROWS = 8;
const CASCADE_COLUMN_W = 380;
const CASCADE_GAP = 48;

export type PositionMap = Record<string, Point>;

export const tableHeight = (table: Table) => BORDER * 2 + HEADER_H + table.columns.length * ROW_H + FOOTER_H;

export function resolvePositions(schema: DbSchema, positions?: DbPositions): PositionMap {
  const map: PositionMap = {};
  const missing: Table[] = [];

  // start of the cascade: the origin, or below everything what has its position, aligned to its left edge
  let left = Infinity;
  let bottom = -Infinity;

  for (const table of schema.tables) {
    const point = positions && Object.hasOwn(positions.tables, table.name) ? positions.tables[table.name] : undefined;
    if (!point) {
      missing.push(table);
      continue;
    }
    map[table.name] = { x: point.x, y: point.y };
    left = Math.min(left, point.x);
    bottom = Math.max(bottom, point.y + tableHeight(table));
  }

  const start = Number.isFinite(left) ? { x: left, y: bottom + CASCADE_GAP } : { x: 0, y: 0 };

  missing.forEach((table, i) => {
    const step = (i % CASCADE_ROWS) * CASCADE_STEP;
    map[table.name] = {
      x: start.x + Math.floor(i / CASCADE_ROWS) * CASCADE_COLUMN_W + step,
      y: start.y + step,
    };
  });

  return map;
}

export function topLeft(map: PositionMap): Point {
  const points = Object.values(map);
  if (!points.length) return { x: 0, y: 0 };
  return {
    x: Math.min(...points.map((p) => p.x)),
    y: Math.min(...points.map((p) => p.y)),
  };
}

/**
 * The line of one relation led by hand: the points it goes through on its way from `from` to `to`.
 */
export type Route = { from: ColumnRef; to: ColumnRef; points: Point[] };

const sameRef = (a: ColumnRef, b: ColumnRef) => a.table === b.table && a.column === b.column;

export const findRoute = (routes: Route[], from: ColumnRef, to: ColumnRef) =>
  routes.find((route) => sameRef(route.from, from) && sameRef(route.to, to));

// the list with the points of one relation replaced, no points: the relation has no route anymore
export function setRoute(routes: Route[], from: ColumnRef, to: ColumnRef, points: Point[]): Route[] {
  const rest = routes.filter((route) => !(sameRef(route.from, from) && sameRef(route.to, to)));
  return points.length ? [...rest, { from, to, points }] : rest;
}

export function readRoutes(positions?: DbPositions): Route[] {
  const routes: Route[] = [];
  for (const [table, position] of Object.entries(positions?.tables ?? {})) {
    for (const bezier of position.bezier ?? []) {
      routes.push({ from: { table, column: bezier.column }, to: bezier.to, points: bezier.points });
    }
  }
  return routes;
}

// for renaming of tables and columns
export const mapRouteRefs = (routes: Route[], fn: (ref: ColumnRef) => ColumnRef): Route[] =>
  routes.map((route) => ({ ...route, from: fn(route.from), to: fn(route.to) }));

/**
 * The routes after a table was moved by `delta`: the points follow it. A point follows the more the closer
 * (in the order of points) it is to the moved table: the one next to it moves almost as much as the table,
 * the one next to the other table almost stays. So the shape of the line stretches instead of breaking.
 * Lines of a table related to itself move with it entirely.
 */
export function shiftRoutes(routes: Route[], table: string, delta: Point): Route[] {
  if (!delta.x && !delta.y) return routes;
  return routes.map((route) => {
    const from = route.from.table === table;
    const to = route.to.table === table;
    if (!from && !to) return route;
    const n = route.points.length;
    return {
      ...route,
      points: route.points.map((point, i) => {
        const towardsTo = (i + 1) / (n + 1);
        const weight = (from ? 1 - towardsTo : 0) + (to ? towardsTo : 0);
        return { x: point.x + delta.x * weight, y: point.y + delta.y * weight };
      }),
    };
  });
}

const round = (point: Point): Point => ({ x: Math.round(point.x), y: Math.round(point.y) });

/**
 * The document to emit: all tables of the schema, in the order of the schema, rounded to full pixels.
 * Only routes of relations existing in the schema are kept.
 */
export function toPositions(schema: DbSchema, map: PositionMap, routes: Route[] = []): DbPositions {
  const tables: Record<string, TablePosition> = {};
  for (const table of schema.tables) {
    const point = map[table.name];
    if (point) tables[table.name] = round(point);
  }
  for (const relation of schema.relations) {
    const route = findRoute(routes, relation.from, relation.to);
    const position = tables[relation.from.table];
    if (!route?.points.length || !position) continue;
    position.bezier = [
      ...(position.bezier ?? []),
      { column: relation.from.column, to: relation.to, points: route.points.map(round) },
    ];
  }
  return { version: 1, tables };
}

// vertical middle of the row of a column, undefined when the table doesn't have such column
export function columnY(table: Table, at: Point, column: string): number | undefined {
  const index = table.columns.findIndex((c) => c.name === column);
  if (index < 0) return undefined;
  return at.y + BORDER + HEADER_H + index * ROW_H + ROW_H / 2;
}

// ---- lines

// length of the straight piece of line sticking out of a table, the curve starts where it ends.
// On the "many" side it is the length of the crow's foot.
export const STUB = 16;

// horizontal extent of a table
export type Span = { x: number; w: number };

// end of a line: the point on the edge of a table and the direction pointing away from the table (-1 left, 1 right)
export type Anchor = Point & { dir: 1 | -1 };

// one cubic bezier: start, two control points, end
export type Segment = [Point, Point, Point, Point];

const anchor = (span: Span, y: number, right: boolean): Anchor => ({
  x: right ? span.x + span.w : span.x,
  y,
  dir: right ? 1 : -1,
});

// the end of the stub: where the curve starts
export const tip = (a: Anchor): Point => ({ x: a.x + a.dir * STUB, y: a.y });

/**
 * Picks the sides of both tables the line should leave from.
 *   - line led by hand: each table uses the side its nearest point of the route is on.
 *   - otherwise: the sides facing each other when there is a room for both stubs between the tables,
 *     else both right sides (the line makes a loop, also for a table related to itself).
 */
export function sides(a: Span, ay: number, b: Span, by: number, points: Point[] = []): [Anchor, Anchor] {
  if (points.length) {
    const first = points[0];
    const last = points[points.length - 1];
    return [anchor(a, ay, first.x >= a.x + a.w / 2), anchor(b, by, last.x >= b.x + b.w / 2)];
  }
  const room = STUB * 2 + 8;
  if (a.x + a.w + room <= b.x) return [anchor(a, ay, true), anchor(b, by, false)];
  if (b.x + b.w + room <= a.x) return [anchor(a, ay, false), anchor(b, by, true)];
  return [anchor(a, ay, true), anchor(b, by, true)];
}

/**
 * The curve between the ends of both stubs, through the given points: one cubic bezier between each two
 * neighbours. It leaves and enters the stubs horizontally and passes every point smoothly (the tangent in
 * a point is parallel to the line between its neighbours, its length is limited by the nearer neighbour, which
 * keeps the curve from overshooting).
 */
export function routeSegments(from: Anchor, to: Anchor, points: Point[] = []): Segment[] {
  const knots = [tip(from), ...points, tip(to)];
  const last = knots.length - 1;
  const reach = (a: Point, b: Point) => Math.max(40, Math.abs(b.x - a.x) / 2);

  // offset of the control point following the knot (the one preceding it is mirrored)
  const tangents: Point[] = knots.map((knot, i) => {
    if (i === 0) return { x: from.dir * reach(knot, knots[1]), y: 0 };
    if (i === last) return { x: -to.dir * reach(knots[last - 1], knot), y: 0 };
    const prev = knots[i - 1];
    const next = knots[i + 1];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const length = Math.hypot(dx, dy) || 1;
    const nearer = Math.min(Math.hypot(knot.x - prev.x, knot.y - prev.y), Math.hypot(next.x - knot.x, next.y - knot.y));
    return { x: ((dx / length) * nearer) / 3, y: ((dy / length) * nearer) / 3 };
  });

  const segments: Segment[] = [];
  for (let i = 0; i < last; i += 1) {
    const a = knots[i];
    const b = knots[i + 1];
    segments.push([
      a,
      { x: a.x + tangents[i].x, y: a.y + tangents[i].y },
      { x: b.x - tangents[i + 1].x, y: b.y - tangents[i + 1].y },
      b,
    ]);
  }
  return segments;
}

export function segmentsPath(segments: Segment[]): string {
  const [start] = segments[0];
  const curves = segments.map(([, c1, c2, end]) => `C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`);
  return `M ${start.x} ${start.y} ${curves.join(" ")}`;
}

export function segmentAt([a, b, c, d]: Segment, t: number): Point {
  const u = 1 - t;
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return {
    x: k[0] * a.x + k[1] * b.x + k[2] * c.x + k[3] * d.x,
    y: k[0] * a.y + k[1] * b.y + k[2] * c.y + k[3] * d.y,
  };
}

// a point of the line which is never one of the points of the route: the place for the buttons of a line
export const segmentsMiddle = (segments: Segment[]) => segmentAt(segments[Math.floor((segments.length - 1) / 2)], 0.5);

/**
 * Index of the segment passing closest to the point. A point added to the route at that index lands
 * between the right two neighbours.
 */
export function nearestSegment(segments: Segment[], point: Point): number {
  const samples = 24;
  let best = 0;
  let bestDistance = Infinity;
  segments.forEach((segment, index) => {
    for (let i = 0; i <= samples; i += 1) {
      const p = segmentAt(segment, i / samples);
      const distance = Math.hypot(p.x - point.x, p.y - point.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
  });
  return best;
}

/**
 * What is drawn at the end of a relation, from the edge of the table to the end of the stub:
 *   "many": a crow's foot, three lines spreading from the end of the stub to the table
 *   "one":  a straight line with a bar across it
 * Either way the curve continues from the same distance from the table.
 */
export function endMark(a: Anchor, kind: "one" | "many"): string {
  const end = tip(a);
  const spread = 6;
  if (kind === "many") {
    return [-spread, 0, spread].map((dy) => `M ${end.x} ${end.y} L ${a.x} ${a.y + dy}`).join(" ");
  }
  const bar = a.x + (a.dir * STUB) / 2;
  return `M ${a.x} ${a.y} L ${end.x} ${end.y} M ${bar} ${a.y - spread} L ${bar} ${a.y + spread}`;
}
