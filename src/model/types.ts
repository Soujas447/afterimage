/** Shared contract for AFTERIMAGE. Every other module depends on these types. */

/** An event flowing through a target system. */
export interface DomainEvent {
  readonly id: string;
  readonly type: string;
  readonly source: string;
  readonly correlationId: string;
  /** Ids of the events that caused this one. The only source of causality. */
  readonly causationIds: readonly string[];
  /** Logical milliseconds, never wall-clock time. */
  readonly occurredAt: number;
  readonly payload: Readonly<Record<string, unknown>>;
}

/** A piece of durable state owned by the target. */
export interface Entity {
  readonly kind: string;
  readonly id: string;
  readonly state: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

/** An external side effect, such as a charge or an email. */
export interface Effect {
  readonly kind: string;
  readonly key: string;
  readonly eventId: string;
}

/** The observable state of a world at one moment. */
export interface Snapshot {
  readonly entities: readonly Entity[];
  readonly effects: readonly Effect[];
}

/** Options for one delivery. A world that does not support an option ignores it. */
export interface DeliverOptions {
  /**
   * Perform this many outside effects (at least one), then throw a `SimulatedCrash`. State the
   * handler already saved stays saved.
   */
  readonly crashAfterEffect?: number;
}

/** Thrown by a world that stops a handler part way through, as `crashAfterEffect` asks. */
export class SimulatedCrash extends Error {
  constructor(message: string = "simulated crash after an outside effect") {
    super(message);
    this.name = "SimulatedCrash";
  }
}

/** True for a `SimulatedCrash`, even one made by another copy of this module. */
export function isSimulatedCrash(thrown: unknown): boolean {
  return thrown instanceof SimulatedCrash || (thrown instanceof Error && thrown.name === "SimulatedCrash");
}

/** A running instance of a target. */
export interface World {
  /** Returns the events emitted. A throw means the event was not acknowledged. */
  deliver(event: DomainEvent, options?: DeliverOptions): Promise<readonly DomainEvent[]>;
  snapshot(): Snapshot;
}

/** An ordinary business flow. It never names a fault. */
export interface Scenario {
  readonly id: string;
  readonly title: string;
  readonly events: readonly DomainEvent[];
}

/** What a target supplies in `afterimage.target.ts`. */
export interface TargetAdapter {
  readonly name: string;
  createWorld(): World;
  readonly scenarios: readonly Scenario[];
  readonly statedInvariants: readonly Invariant[];
}

/** A location in the target source. */
export interface SourceRef {
  /** Repo-relative, forward slashes. */
  readonly file: string;
  readonly line: number;
  readonly endLine: number;
  readonly excerpt: string;
}

/** A machine-checkable rule. */
export type InvariantRule =
  | { readonly type: "terminal-state"; readonly entityKind: string; readonly state: string }
  | { readonly type: "effect-once"; readonly effectKind: string };

/** One piece of support for an invariant. */
export interface Evidence {
  readonly kind: "stated" | "guard" | "declaration" | "test" | "nominal-history";
  readonly detail: string;
  readonly ref?: SourceRef;
}

/** A property the target is expected to uphold. */
export interface Invariant {
  readonly id: string;
  readonly rule: InvariantRule;
  /** Plain English statement of the rule. */
  readonly statement: string;
  readonly origin: "stated" | "inferred";
  /** Between 0 and 1. */
  readonly confidence: number;
  readonly evidence: readonly Evidence[];
}

/** Trusted means developer-stated, or inferred from at least two distinct kinds of evidence. */
export function isTrusted(invariant: Invariant): boolean {
  if (invariant.origin === "stated") return true;
  const kinds = new Set(invariant.evidence.map((item) => item.kind));
  return kinds.size >= 2;
}

/** A fault applied to a nominal history. */
export type Perturbation =
  | { readonly type: "duplicate"; readonly eventId: string; readonly afterEventId: string }
  | { readonly type: "delay"; readonly eventId: string; readonly afterEventId: string }
  | { readonly type: "reorder"; readonly eventId: string; readonly beforeEventId: string }
  | { readonly type: "crash-before-ack"; readonly eventId: string }
  /** The handler stops after `effectIndex` outside effects (1 or more); the event is redelivered. */
  | { readonly type: "crash-after-effect"; readonly eventId: string; readonly effectIndex: number };

/** A change of entity state caused by a delivery. */
export interface Transition {
  readonly entityKind: string;
  readonly entityId: string;
  /** Null when the entity was created. */
  readonly from: string | null;
  readonly to: string;
  readonly eventId: string;
  readonly seq: number;
}

/** One attempt to hand an event to the world. */
export interface Delivery {
  readonly seq: number;
  readonly event: DomainEvent;
  readonly attempt: number;
  readonly cause: "nominal" | "duplicate" | "delay" | "reorder" | "redelivery";
  readonly acknowledged: boolean;
  readonly error?: string;
  /** Ids of the events the handler emitted. Present only when the delivery was acknowledged. */
  readonly emitted?: readonly string[];
  readonly transitions: readonly Transition[];
  readonly effects: readonly Effect[];
}

/** The full record of one scenario run. */
export interface ExecutedHistory {
  readonly scenarioId: string;
  readonly perturbations: readonly Perturbation[];
  readonly deliveries: readonly Delivery[];
  readonly final: Snapshot;
}

/** An invariant broken at a given delivery. */
export interface Violation {
  readonly invariantId: string;
  readonly deliverySeq: number;
  readonly explanation: string;
}

/** How sure we are that a finding is a real defect. */
export type Verdict = "confirmed" | "suspicious" | "needs-review";

/** A hypothesis tested by running a perturbed history. */
export interface Experiment {
  readonly id: string;
  readonly scenarioId: string;
  readonly hypothesis: string;
  readonly perturbations: readonly Perturbation[];
  readonly expected: Snapshot;
  readonly actual: Snapshot;
  readonly violations: readonly Violation[];
  readonly diverged: boolean;
  readonly reproductions: { readonly attempted: number; readonly matched: number };
  readonly outcomeHash: string;
}

/** A defect worth a person's attention. */
export interface Finding {
  readonly id: string;
  readonly verdict: Verdict;
  readonly title: string;
  readonly invariantId: string | null;
  /** The minimal experiment that still shows the defect. */
  readonly minimal: Experiment;
  readonly history: ExecutedHistory;
  /** Ids of related experiments. */
  readonly related: readonly string[];
  readonly refs: readonly SourceRef[];
}

/** What static analysis learned about one event handler. */
export interface HandlerInfo {
  readonly eventType: string;
  readonly ref: SourceRef;
  readonly emits: readonly string[];
  readonly writes: readonly {
    readonly entityKind: string | null;
    readonly state: string;
    readonly ref: SourceRef;
  }[];
  readonly guards: readonly { readonly expression: string; readonly ref: SourceRef }[];
  readonly effects: readonly { readonly kind: string; readonly ref: SourceRef }[];
  readonly dedupes: boolean;
}

/** The cartographer's picture of a target repository. */
export interface RepoModel {
  readonly root: string;
  readonly handlers: readonly HandlerInfo[];
  readonly invariants: readonly Invariant[];
  readonly filesScanned: number;
}
