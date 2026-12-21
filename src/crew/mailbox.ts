import { FileAgentMailboxStore } from "@future-agi/omega-core";
import type { AgentMailboxAcknowledgementStatus, AgentReference } from "@future-agi/omega-core";
import { ROLES } from "./types.ts";
import type { Clock, Role } from "./types.ts";

/** The mailbox address of a role: `agent:<role>`. */
export function roleRef(role: Role): AgentReference {
  return { id: `agent:${role}`, kind: "agent", name: role };
}

/** A delivery id depends only on the investigation and the stage, so a resumed stage finds its delivery. */
export function deliveryId(investigationId: string, stage: string): string {
  return `${investigationId}:${stage}`;
}

export interface Handoff {
  readonly investigationId: string;
  readonly stage: string;
  readonly from: Role;
  readonly to: Role;
  readonly content: string;
}

/** The delivery a handoff lives in, and whether this call created it. */
export interface Sent {
  readonly id: string;
  readonly fresh: boolean;
}

/** Handoffs between the crew's roles, kept in the run's `mailbox.json`. */
export class Crew {
  readonly #store: FileAgentMailboxStore;
  readonly #sessionId: string;
  readonly #clock: Clock;

  constructor(file: string, runId: string, clock: Clock) {
    this.#store = new FileAgentMailboxStore(file);
    this.#sessionId = `run-${runId}`;
    this.#clock = clock;
  }

  /** Creates the run's session with one participant per role, unless it already exists. */
  async open(objective: string): Promise<void> {
    if ((await this.#store.getSession(this.#sessionId)) !== undefined) return;
    const now = this.#clock().toISOString();
    await this.#store.saveSession({
      id: this.#sessionId,
      objective,
      createdAt: now,
      updatedAt: now,
      participants: ROLES.map((role) => ({ endpoint: roleRef(role), role: "worker" as const })),
    });
  }

  /** Sends a handoff unless this investigation and stage already have one. `fresh` is false for a resent stage. */
  async send(handoff: Handoff): Promise<Sent> {
    const id = deliveryId(handoff.investigationId, handoff.stage);
    if ((await this.#store.getDelivery(id)) !== undefined) return { id, fresh: false };
    const now = this.#clock().toISOString();
    await this.#store.appendDelivery({
      id,
      sessionId: this.#sessionId,
      threadId: id,
      createdAt: now,
      requiresAck: true,
      message: {
        id: `message:${id}`,
        from: roleRef(handoff.from),
        to: roleRef(handoff.to),
        intent: "handoff",
        content: handoff.content,
        timestamp: now,
      },
    });
    return { id, fresh: true };
  }

  /** The receiver claims the delivery. False when it was claimed already, as after a crash. */
  async claim(id: string, role: Role): Promise<boolean> {
    const claimed = await this.#store.claimNextDelivery(
      { sessionId: this.#sessionId, threadId: id, statuses: ["queued"] },
      roleRef(role),
      { now: this.#clock().toISOString() },
    );
    return claimed !== undefined;
  }

  /** The receiver acknowledges with a summary and the ledger hashes that back it. Once only. */
  async acknowledge(
    id: string,
    role: Role,
    summary: string,
    evidenceRefs: readonly string[],
    status: AgentMailboxAcknowledgementStatus = "handled",
  ): Promise<void> {
    if ((await this.#store.getDelivery(id))?.acknowledgement !== undefined) return;
    await this.#store.acknowledgeDelivery(id, {
      status,
      by: roleRef(role),
      at: this.#clock().toISOString(),
      summary,
      evidenceRefs,
    });
  }

  async status(id: string): Promise<string | null> {
    return (await this.#store.getDelivery(id))?.status ?? null;
  }
}
