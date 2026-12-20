import type { DomainEvent } from "../model/types.ts";

/** The causal structure of a set of events. Causality comes only from `causationIds`. */
export interface CausalGraph {
  /** Event ids in the order the events were supplied. */
  readonly ids: readonly string[];
  /** Direct causes of each event. */
  readonly causes: ReadonlyMap<string, readonly string[]>;
  /** Every transitive cause of each event. */
  readonly ancestors: ReadonlyMap<string, ReadonlySet<string>>;
}

function directCauses(events: readonly DomainEvent[]): Map<string, readonly string[]> {
  const causes = new Map<string, readonly string[]>();
  for (const event of events) {
    if (causes.has(event.id)) throw new Error(`duplicate event id ${event.id}`);
    causes.set(event.id, event.causationIds);
  }
  for (const [id, parents] of causes) {
    const unknown = parents.find((parent) => !causes.has(parent));
    if (unknown !== undefined) throw new Error(`event ${id} has unknown cause ${unknown}`);
  }
  return causes;
}

function resolveAncestors(causes: ReadonlyMap<string, readonly string[]>): Map<string, Set<string>> {
  const resolved = new Map<string, Set<string>>();
  const visiting = new Set<string>();
  const resolve = (id: string): Set<string> => {
    const known = resolved.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) throw new Error(`causal cycle through event ${id}`);
    visiting.add(id);
    const found = new Set<string>();
    for (const parent of causes.get(id) ?? []) {
      found.add(parent);
      for (const ancestor of resolve(parent)) found.add(ancestor);
    }
    visiting.delete(id);
    resolved.set(id, found);
    return found;
  };
  for (const id of causes.keys()) resolve(id);
  return resolved;
}

/** Builds the causal graph. Throws on a duplicate id, a cycle or an unknown cause. */
export function causalGraph(events: readonly DomainEvent[]): CausalGraph {
  const causes = directCauses(events);
  return { ids: events.map((event) => event.id), causes, ancestors: resolveAncestors(causes) };
}

/** Causally valid orders, in deterministic order. */
export interface LinearExtensions {
  readonly orders: readonly (readonly string[])[];
  /** True when more valid orders exist than `limit`. */
  readonly truncated: boolean;
}

function readyIds(graph: CausalGraph, placed: ReadonlySet<string>): string[] {
  return graph.ids.filter(
    (id) => !placed.has(id) && (graph.causes.get(id) ?? []).every((cause) => placed.has(cause)),
  );
}

/**
 * Enumerates causally valid orders, always choosing the earliest supplied event first, so the
 * supplied order comes first when it is itself valid.
 */
export function linearExtensions(events: readonly DomainEvent[], limit: number): LinearExtensions {
  const graph = causalGraph(events);
  const orders: string[][] = [];
  const placed = new Set<string>();
  const current: string[] = [];
  let truncated = false;
  const visit = (): void => {
    if (current.length === graph.ids.length) {
      if (orders.length >= limit) truncated = true;
      else orders.push([...current]);
      return;
    }
    for (const id of readyIds(graph, placed)) {
      placed.add(id);
      current.push(id);
      visit();
      current.pop();
      placed.delete(id);
      if (truncated) return;
    }
  };
  visit();
  return { orders, truncated };
}
