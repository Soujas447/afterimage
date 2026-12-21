import type { HistoryView } from "../src/server/history.ts";

export interface Geometry {
  readonly pitch: number;
  readonly left: number;
  readonly right: number;
  readonly arcArea: number;
  readonly threadGap: number;
  readonly trackGap: number;
  readonly row: number;
  readonly bottom: number;
}

export const DEFAULTS: Readonly<Geometry>;

export interface LaidEvent {
  readonly id: string;
  readonly type: string;
  readonly index: number;
  readonly x: number;
  readonly xValid: number;
  readonly deliveries: readonly number[];
}

export interface LaidDelivery {
  readonly seq: number;
  readonly index: number;
  readonly eventId: string;
  readonly x: number;
  /** Null when a valid history would not process this delivery at all. */
  readonly xValid: number | null;
  readonly repeat: boolean;
  readonly acknowledged: boolean;
  readonly violated: boolean;
}

export interface LaidThread {
  readonly eventId: string;
  readonly seq: number;
  readonly x1: number;
  readonly x2: number;
  readonly x1Valid: number;
  readonly x2Valid: number | null;
  readonly shape: "vertical" | "slant" | "fork";
  readonly offset: number;
}

export interface LaidArc {
  readonly from: string;
  readonly to: string;
  readonly kind: "observed" | "inferred";
  readonly x1: number;
  readonly x2: number;
  readonly x1Valid: number;
  readonly x2Valid: number;
  readonly height: number;
}

export interface TrackChange {
  readonly seq: number;
  readonly x: number;
  readonly from: string | null;
  readonly to: string;
  readonly invariantId: string | null;
}

export interface LaidTrack {
  readonly key: string;
  readonly kind: string;
  readonly id: string;
  readonly y: number;
  readonly segments: readonly { readonly x1: number; readonly x2: number; readonly state: string; readonly seq: number | null }[];
  readonly breaks: readonly TrackChange[];
}

export interface Layout {
  readonly pitch: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
  readonly upperY: number;
  readonly lowerY: number;
  readonly events: readonly LaidEvent[];
  readonly deliveries: readonly LaidDelivery[];
  readonly threads: readonly LaidThread[];
  readonly arcs: readonly LaidArc[];
  readonly tracks: readonly LaidTrack[];
  readonly valid: { readonly order: readonly string[]; readonly dropped: readonly number[] };
}

export interface Selection {
  readonly rail: "upper" | "lower";
  readonly index: number;
}

export function layoutHistory(view: HistoryView, options?: Partial<Geometry>): Layout;
export function validOrder(events: HistoryView["events"], edges: HistoryView["edges"]): string[];
export function relatedTo(
  view: HistoryView,
  selection: Selection,
): { eventId: string | null; events: Set<string>; deliveries: Set<number> };
export function moveSelection(view: HistoryView, selection: Selection, key: string): Selection;
