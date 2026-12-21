/**
 * The world around the vendored webhook: Stripe and the Supabase database, in memory. Everything
 * else that runs is the project's own code. Its two npm packages are replaced by a module hook.
 */
import { registerHooks } from "node:module";

export type Row = Readonly<Record<string, unknown>> & { readonly id: string };
type Failure = { readonly message: string } | null;
interface Answer {
  readonly data: unknown;
  readonly error: Failure;
}

const HERE = new URL("./", import.meta.url);
const TABLES = ["users", "customers", "products", "prices", "subscriptions"] as const;
export type TableName = (typeof TABLES)[number];
/** The foreign keys of the project's `schema.sql` between these tables. */
const REFERENCES: readonly { readonly from: TableName; readonly column: string; readonly to: TableName }[] = [
  { from: "prices", column: "product_id", to: "products" },
  { from: "subscriptions", column: "price_id", to: "prices" },
];
/** Events that say an object is gone, and the table it is gone from. */
const DELETIONS: ReadonlyMap<string, TableName> = new Map([["product.deleted", "products"], ["price.deleted", "prices"]]);

/** What Stripe itself holds, whatever order its events are delivered in. */
class StripeTruth {
  readonly #objects = new Map<string, { readonly at: number; readonly value: Row }>();

  /** Something happened at Stripe. An older event never overwrites a newer state. */
  happened(value: Row, at: number): void {
    const known = this.#objects.get(value.id);
    if (known === undefined || at >= known.at) this.#objects.set(value.id, { at, value });
  }

  retrieve(id: string): Row {
    const found = this.#objects.get(id);
    if (found === undefined) throw new Error(`No such object: '${id}'`);
    return found.value;
  }
}

class Database {
  readonly #tables = new Map<string, Map<string, Row>>(TABLES.map((name) => [name, new Map<string, Row>()]));

  #table(name: string): Map<string, Row> {
    const table = this.#tables.get(name);
    if (table === undefined) throw new Error(`relation "${name}" does not exist`);
    return table;
  }

  rows(name: string): Row[] {
    return [...this.#table(name).values()];
  }

  upsert(name: string, row: Row): Failure {
    const broken = REFERENCES.find((ref) => {
      const target = row[ref.column];
      return ref.from === name && typeof target === "string" && !this.#table(ref.to).has(target);
    });
    if (broken !== undefined) return { message: `insert or update on table "${name}" violates foreign key constraint "${name}_${broken.column}_fkey"` };
    const table = this.#table(name);
    table.set(row.id, { ...table.get(row.id), ...row });
    return null;
  }

  remove(name: string, id: string): Failure {
    const held = REFERENCES.find((ref) => ref.to === name && this.rows(ref.from).some((row) => row[ref.column] === id));
    if (held !== undefined) return { message: `update or delete on table "${name}" violates foreign key constraint on table "${held.from}"` };
    this.#table(name).delete(id);
    return null;
  }
}

interface Surroundings {
  readonly database: Database;
  readonly stripe: StripeTruth;
}

/** The vendored module makes its clients once, when it loads, so they look up the world in use. */
let current: Surroundings = { database: new Database(), stripe: new StripeTruth() };

type Matcher = (row: Row) => boolean;

/** The part of the Supabase query builder the project uses. */
interface Query extends Promise<Answer> {
  eq(column: string, value: unknown): Query;
  maybeSingle(): Promise<Answer>;
  single(): Promise<Answer>;
}

/** Runs once, after the filters chained onto it are in place. The real one runs only when awaited. */
function query(run: (matches: Matcher) => Answer): Query {
  const tests: Matcher[] = [];
  const answer = Promise.resolve().then(() => run((row) => tests.every((passes) => passes(row))));
  const maybeSingle = async (): Promise<Answer> => {
    const { data, error } = await answer;
    return { data: Array.isArray(data) ? (data[0] ?? null) : null, error };
  };
  const built: Query = Object.assign(answer, {
    eq: (column: string, value: unknown): Query => {
      tests.push((row) => row[column] === value);
      return built;
    },
    maybeSingle,
    single: async (): Promise<Answer> => {
      const first = await maybeSingle();
      return first.data === null ? { data: null, error: { message: "no rows returned" } } : first;
    },
  });
  return built;
}

/** Applies `change` to each row and stops at the first failure. */
function each(rows: readonly Row[], change: (row: Row) => Failure): Answer {
  for (const row of rows) {
    const error = change(row);
    if (error !== null) return { data: null, error };
  }
  return { data: null, error: null };
}

/** Stands in for `createClient` of `@supabase/supabase-js`. */
export function createClient(): { from(table: string): unknown } {
  return {
    from: (table) => {
      const matching = (matches: Matcher): Row[] => current.database.rows(table).filter(matches);
      return {
        select: () => query((matches) => ({ data: matching(matches), error: null })),
        upsert: (rows: readonly Row[]) => query(() => each(rows, (row) => current.database.upsert(table, row))),
        update: (values: object) => query((matches) => each(matching(matches), (row) => current.database.upsert(table, { ...row, ...values }))),
        delete: () => query((matches) => each(matching(matches), (row) => current.database.remove(table, row.id))),
      };
    },
  };
}

const retriever = { retrieve: async (id: string): Promise<Row> => current.stripe.retrieve(id) };

/** Stands in for the `stripe` package. Signatures are not checked. Retrieving returns Stripe's own latest state. */
export default class Stripe {
  readonly webhooks = { constructEvent: (body: string): unknown => JSON.parse(body) };
  readonly products = retriever;
  readonly prices = retriever;
  readonly subscriptions = retriever;
}

const PACKAGES = new Set(["stripe", "@supabase/supabase-js"]);

registerHooks({
  resolve(specifier, context, next) {
    if (PACKAGES.has(specifier)) return { url: import.meta.url, shortCircuit: true };
    if (specifier.startsWith("@/")) return { url: new URL(`${specifier.slice(2)}.ts`, HERE).href, shortCircuit: true };
    return next(specifier, context);
  },
});

type Webhook = (request: Request) => Promise<Response>;

/** Loads the project's route. The path is computed because the vendored code is outside our type check. */
async function loadWebhook(): Promise<Webhook> {
  const route = new URL("app/api/webhooks/route.ts", HERE).href;
  const loaded = (await import(route)) as { readonly POST: Webhook };
  return loaded.POST;
}

/**
 * Runs `work` with the project's logging hidden and its retry waits skipped: no other event arrives
 * during a wait here, so waiting would change nothing. Both are put back afterwards.
 */
async function undisturbed<T>(work: () => Promise<T>): Promise<T> {
  const { log } = console;
  const { setTimeout: wait } = globalThis;
  console.log = () => undefined;
  globalThis.setTimeout = ((run: () => void) => wait(run, 0)) as typeof setTimeout;
  try {
    return await work();
  } finally {
    console.log = log;
    globalThis.setTimeout = wait;
  }
}

/** A database and a Stripe account around the project's webhook. */
export class BillingWorld {
  readonly #surroundings: Surroundings = { database: new Database(), stripe: new StripeTruth() };
  /** The table of each object whose deletion has been delivered. */
  readonly #gone = new Map<string, TableName>();

  constructor() {
    this.#surroundings.database.upsert("customers", { id: "user-1", stripe_customer_id: "cus_1" });
  }

  /** Delivers one Stripe event as an HTTP request. `at` is when it happened at Stripe. Rejects unless the answer is 200. */
  async deliver(type: string, object: Row, at: number): Promise<void> {
    current = this.#surroundings;
    const table = DELETIONS.get(type);
    if (table !== undefined) this.#gone.set(object.id, table);
    current.stripe.happened(table === undefined ? object : { id: object.id, deleted: true }, at);
    process.env["STRIPE_WEBHOOK_SECRET"] = "not-checked";
    const post = await loadWebhook();
    const request = new Request("http://localhost/api/webhooks", {
      method: "POST",
      headers: { "stripe-signature": "not-checked" },
      body: JSON.stringify({ type, data: { object } }),
    });
    const response = await undisturbed(() => post(request));
    if (response.status !== 200) throw new Error(`the webhook answered ${response.status}: ${await response.text()}`);
  }

  rows(table: TableName): Row[] {
    return this.#surroundings.database.rows(table);
  }

  /** Ids whose deletion was delivered and that have no row, whether or not they ever had one. */
  deleted(table: TableName): string[] {
    const present = new Set(this.rows(table).map((row) => row.id));
    return [...this.#gone].filter(([id, where]) => where === table && !present.has(id)).map(([id]) => id);
  }
}
