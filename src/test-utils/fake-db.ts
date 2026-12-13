/**
 * A very small in-memory stand-in for the Supabase query builder, for unit
 * tests of server code. It supports only the calls our server modules make:
 * select / insert / update / delete with eq, in, is, gte, lte, order, limit, single
 * and maybeSingle. Not for production use.
 */

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

interface Result<T> {
  data: T;
  error: { message: string; code?: string } | null;
}

export interface FakeDbOptions {
  /** Called before a row is inserted; throw `{ code, message }` to reject. */
  beforeInsert?: (table: string, row: Row, rows: Row[]) => void;
}

class Query implements PromiseLike<Result<Row[] | Row | null>> {
  private filters: Filter[] = [];
  private mode: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private payload: Row | Row[] | null = null;
  private returning = false;
  private cardinality: 'none' | 'single' | 'maybe' = 'none';
  private sort: { column: string; ascending: boolean } | null = null;
  private max: number | null = null;

  constructor(
    private readonly db: FakeDb,
    private readonly table: string
  ) {}

  select(_columns?: string) {
    if (this.mode !== 'select') {
      this.returning = true;
    }
    return this;
  }
  insert(payload: Row | Row[]) {
    this.mode = 'insert';
    this.payload = payload;
    return this;
  }
  delete() {
    this.mode = 'delete';
    return this;
  }
  update(payload: Row) {
    this.mode = 'update';
    this.payload = payload;
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push(row => row[column] === value);
    return this;
  }
  /** JSON containment, as PostgREST does for a jsonb column given a JSON string. */
  contains(column: string, value: string) {
    const wanted = JSON.parse(value) as unknown[];
    this.filters.push(row => {
      const cell = row[column];
      return Array.isArray(cell) && wanted.every(item => cell.includes(item));
    });
    return this;
  }
  in(column: string, values: unknown[]) {
    this.filters.push(row => values.includes(row[column]));
    return this;
  }
  is(column: string, value: null) {
    this.filters.push(row => (row[column] ?? null) === value);
    return this;
  }
  gte(column: string, value: string | number) {
    this.filters.push(row => (row[column] as string | number) >= value);
    return this;
  }
  lte(column: string, value: string | number) {
    this.filters.push(row => (row[column] as string | number) <= value);
    return this;
  }
  lt(column: string, value: string | number) {
    this.filters.push(row => (row[column] as string | number) < value);
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.sort = { column, ascending: options?.ascending ?? true };
    return this;
  }
  limit(count: number) {
    this.max = count;
    return this;
  }
  single() {
    this.cardinality = 'single';
    return this.run();
  }
  maybeSingle() {
    this.cardinality = 'maybe';
    return this.run();
  }

  then<TResult1 = Result<Row[] | Row | null>, TResult2 = never>(
    onfulfilled?:
      | ((
          value: Result<Row[] | Row | null>
        ) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    return this.run().then(onfulfilled, onrejected);
  }

  private async run(): Promise<Result<Row[] | Row | null>> {
    const rows = this.db.rows(this.table);
    let affected: Row[];

    try {
      if (this.mode === 'insert') {
        const incoming = Array.isArray(this.payload)
          ? this.payload
          : [this.payload as Row];
        affected = incoming.map(row => {
          const complete: Row = {
            id: `row-${this.db.nextId()}`,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...row,
          };
          this.db.options.beforeInsert?.(this.table, complete, rows);
          rows.push(complete);
          return complete;
        });
      } else if (this.mode === 'update') {
        affected = rows.filter(row => this.filters.every(f => f(row)));
        for (const row of affected) {
          Object.assign(row, this.payload, {
            updated_at: new Date().toISOString(),
          });
        }
      } else if (this.mode === 'delete') {
        affected = rows.filter(row => this.filters.every(f => f(row)));
        for (const row of affected) {
          rows.splice(rows.indexOf(row), 1);
        }
      } else {
        affected = rows.filter(row => this.filters.every(f => f(row)));
      }
    } catch (error) {
      return {
        data: null,
        error: error as { message: string; code?: string },
      };
    }

    if (this.sort) {
      const { column, ascending } = this.sort;
      affected = [...affected].sort((a, b) => {
        const left = String(a[column] ?? '');
        const right = String(b[column] ?? '');
        return ascending
          ? left.localeCompare(right)
          : right.localeCompare(left);
      });
    }
    if (this.max !== null) {
      affected = affected.slice(0, this.max);
    }

    const visible =
      this.mode === 'select' || this.returning ? affected : ([] as Row[]);

    if (this.cardinality === 'single') {
      return visible.length === 1
        ? { data: visible[0] as Row, error: null }
        : { data: null, error: { message: 'expected exactly one row' } };
    }
    if (this.cardinality === 'maybe') {
      return { data: visible[0] ?? null, error: null };
    }
    return { data: visible, error: null };
  }
}

export class FakeDb {
  private readonly tables = new Map<string, Row[]>();
  private counter = 0;

  constructor(
    seed: Record<string, Row[]> = {},
    public readonly options: FakeDbOptions = {}
  ) {
    for (const [table, rows] of Object.entries(seed)) {
      this.tables.set(
        table,
        rows.map(row => ({ ...row }))
      );
    }
  }

  nextId(): number {
    this.counter += 1;
    return this.counter;
  }

  rows(table: string): Row[] {
    let rows = this.tables.get(table);
    if (!rows) {
      rows = [];
      this.tables.set(table, rows);
    }
    return rows;
  }

  from(table: string): Query {
    return new Query(this, table);
  }
}
