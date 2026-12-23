import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";

const ROOT = new URL("./", import.meta.url);
const PACKAGES = new URL("packages/", ROOT).href;
const dbPromise = PGlite.create();
let activeSchema: string | undefined;

class Pool {
  readonly totalCount = 0;
  readonly idleCount = 0;
  readonly waitingCount = 0;

  async query(text: string, values?: readonly unknown[]): Promise<{ rows: readonly Record<string, unknown>[]; rowCount: number }> {
    const db = await dbPromise;
    if (text.trimStart().startsWith("DO ")) {
      await db.exec(text);
      return { rows: [], rowCount: 0 };
    }
    const result = await db.query(text, values as unknown[] | undefined);
    return { rows: result.rows as Record<string, unknown>[], rowCount: result.affectedRows ?? 0 };
  }

  async connect(): Promise<{ query: Pool["query"]; release(): void }> {
    return { query: this.query.bind(this), release() {} };
  }

  on(): void {}
  async end(): Promise<void> {}
}

const log = { debug() {}, info() {}, warn() {}, error() {} };
const msg = {
  record: (record: unknown) => ({ type: "record", record }),
  source_state: (source_state: unknown) => ({ type: "source_state", source_state }),
};
const aliases: Readonly<Record<string, string>> = {
  "checkout.session": "checkout_session",
  "radar.early_fraud_warning": "early_fraud_warning",
  "entitlements.active_entitlement": "active_entitlement",
  "entitlements.feature": "active_entitlement",
};
const normalizeStripeObjectName = (name: string): string => aliases[name] ?? name;
const protocolUrl = import.meta.url;
const loggerUrl = import.meta.url;
const specUrl = `data:text/javascript,${encodeURIComponent("export default {}; export const configSchema = {};")}`;
const awsUrl = `data:text/javascript,${encodeURIComponent("export async function buildRdsIamPasswordFn() { throw new Error('AWS is unavailable'); }")}`;
const pgUrl = import.meta.url;
const registryUrl = import.meta.url;
const utilityUrl = import.meta.url + "#util";

function packageSpecifier(specifier: string): string | undefined {
  if (specifier === "pg") return pgUrl;
  if (specifier === "@stripe/sync-protocol") return protocolUrl;
  if (specifier === "@stripe/sync-util-postgres") return utilityUrl;
  return undefined;
}

function localStandIn(specifier: string, parentURL: string): string | undefined {
  if (specifier === "./logger.js") return loggerUrl;
  if (specifier === "./spec.js") return specUrl;
  if (specifier === "./aws.js") return awsUrl;
  if (specifier === "./resourceRegistry.js" && parentURL.includes("source-stripe")) return registryUrl;
  if (specifier === "./index.js" && parentURL.includes("source-stripe")) return protocolUrl;
  return undefined;
}

function utilityModuleUrl(): string {
  const sqlUrl = new URL("packages/util-postgres/src/sql.ts", ROOT).href;
  const upsertUrl = new URL("packages/util-postgres/src/upsert.ts", ROOT).href;
  const source = `export { sql, ident, identList, qualifiedTable } from ${JSON.stringify(sqlUrl)}; export { upsertWithStats } from ${JSON.stringify(upsertUrl)}; export const withPgConnectProxy = (value) => value; export const withQueryLogging = (value) => value; export const stripSslParams = (value) => value; export const sslConfigFromConnectionString = () => false;`;
  return `data:text/javascript,${encodeURIComponent(source)}`;
}

registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL ?? "";
    if (parent.startsWith(PACKAGES)) {
      const external = packageSpecifier(specifier);
      if (external !== undefined) return { url: external === utilityUrl ? utilityModuleUrl() : external, shortCircuit: true };
      const standIn = localStandIn(specifier, parent);
      if (standIn !== undefined) return { url: standIn, shortCircuit: true };
      if (specifier.startsWith("./") && specifier.endsWith(".js")) {
        const target = new URL(`${specifier.slice(0, -3)}.ts`, parent);
        if (existsSync(target)) return { url: target.href, shortCircuit: true };
      }
    }
    return next(specifier, context);
  },
});

export interface Row extends Readonly<Record<string, unknown>> { readonly id: string }

export class StripeSyncWorld {
  readonly #seen = new Map<string, Set<string>>();
  readonly #rows = new Map<string, readonly Record<string, unknown>[]>();
  #setup = false;

  readonly schema: string;

  constructor(schema: string) { this.schema = schema; }

  async prepare(): Promise<void> {
    const db = await dbPromise;
    if (activeSchema !== undefined && activeSchema !== this.schema) {
      await db.exec(`DROP SCHEMA IF EXISTS "${activeSchema}" CASCADE`);
    }
    activeSchema = this.schema;
  }

  async deliver(event: Record<string, unknown>): Promise<void> {
    if (activeSchema !== this.schema) throw new Error("world schema is no longer active");
    const sourcePath = "./packages/source-stripe/src/" + "process-event.ts";
    const destinationPath = "./packages/destination-postgres/src/" + "index.ts";
    const { processStripeEvent } = await import(sourcePath);
    const { default: destination } = await import(destinationPath);
    const catalog = makeCatalog();
    const config = { schema: this.schema, url: "postgres://pglite", batch_size: 100 };
    if (!this.#setup) {
      for await (const ignored of destination.setup({ config, catalog })) void ignored;
      this.#setup = true;
    }
    const messages = processStripeEvent(event, {}, catalog, registry, new Set(catalog.streams.map(({ stream }) => stream.name)), "acct_1");
    for await (const result of destination.write({ config, catalog }, messages)) {
      const status = result as { readonly stream_status?: { readonly status?: string; readonly error?: string } };
      if (status.stream_status?.status === "error") throw new Error(status.stream_status.error ?? "destination write failed");
    }
    await this.readTables(catalog.streams.map(({ stream }) => stream.name));
  }

  rows(table: string): readonly Record<string, unknown>[] { return this.#rows.get(table) ?? []; }

  private async readTables(tables: readonly string[]): Promise<void> {
    const db = await dbPromise;
    for (const table of tables) {
      const result = await db.query(`SELECT id, _raw_data FROM "${this.schema}"."${table}"`);
      const rows = result.rows as Record<string, unknown>[];
      this.#rows.set(table, rows);
      const ids = this.#seen.get(table) ?? new Set<string>();
      for (const row of rows) ids.add(String(row["id"]));
      this.#seen.set(table, ids);
    }
  }

  deleted(table: string): readonly string[] {
    const present = new Set(this.rows(table).map((row) => String(row["id"])));
    return [...(this.#seen.get(table) ?? [])].filter((id) => !present.has(id));
  }
}

const registry = Object.fromEntries(["product", "price", "subscription", "subscription_item"].map((name) => [name, { tableName: name }]));
function makeCatalog() {
  const json_schema = { type: "object", properties: { id: { type: "string" }, _account_id: { type: "string" }, _updated_at: { type: "integer" } }, required: ["id", "_account_id", "_updated_at"] };
  return { streams: ["product", "price", "subscription", "subscription_item"].map((name) => ({ stream: { name, primary_key: [["id"], ["_account_id"]], newer_than_field: "_updated_at", json_schema }, system_columns: [] })) };
}

export default class Pg { static Pool = Pool; }
export { Pool, log, msg, normalizeStripeObjectName };
