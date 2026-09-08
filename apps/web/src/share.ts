import type { Chart } from "@barline/chart-schema";
import type { LoopRange } from "./playback";
import { validatePrivateChartRecord } from "./sync/records";

/**
 * A chart in a link (M3-6), with the tempo and the loop it was practised at
 * (M3-16), because the assignment is the bars and the speed and those get lost
 * when they travel in a separate message.
 *
 * The chart travels in the URL fragment, so nothing is fetched and nothing is
 * stored: a fragment is never sent to a server, so a chart handed to a student
 * does not pass through ours on the way. That is also why there is no share
 * table, no share id to expire and nothing to take down. Measured on the
 * fixtures, a six bar lesson chart is about 740 characters and the 39 bar
 * conventions sheet about 1,900, both comfortably inside a link.
 *
 * A link is input from anyone, so everything here treats it that way: a length
 * cap before decoding, a bound on what decompression may produce, and the
 * document run through the same validator that guards localStorage, which
 * itself runs the engraver's nine rules.
 */

/** The most encoded characters a link may carry. Far above a real chart, far below anything worth parsing. */
export const SHARE_MAX_CHARS = 100_000;
/** The most bytes decompression may produce. A short payload can inflate without a bound, so it gets one. */
export const SHARE_MAX_BYTES = 262_144;

/** The chart a link carried, with whatever practice settings travelled with it. */
export interface SharedChart {
  chart: Chart;
  bpm?: number;
  loop?: LoopRange;
}

/** The wire shape. Short keys because every character is a character of link. */
interface Wire {
  c: unknown;
  t?: unknown;
  l?: unknown;
}

/**
 * These bytes through deflate or inflate, bounded. The source is built by hand
 * rather than from a Blob, because jsdom's Blob has no `stream()` and the tests
 * should exercise the same path the browser does. The cast is because the DOM
 * types have a readable of `Uint8Array` meeting a writable of `BufferSource`,
 * which do not line up even though the values do.
 */
function through(bytes: Uint8Array, transform: CompressionStream | DecompressionStream, cap: number): Promise<Uint8Array | null> {
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  });
  const pair = transform as unknown as ReadableWritablePair<Uint8Array, Uint8Array>;
  return readAll(source.pipeThrough(pair), cap);
}

const toBase64Url = (bytes: Uint8Array): string => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromBase64Url = (text: string): Uint8Array | null => {
  try {
    const padded = text.replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
};

/** Deflate where the browser offers it. Absent, the link is longer but still a link, which the version character records. */
const canCompress = (): boolean => typeof CompressionStream === "function" && typeof DecompressionStream === "function";

async function readAll(stream: ReadableStream, cap: number): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array };
      if (done || !value) break;
      size += value.length;
      // Stop the moment it is too big rather than after building the whole thing.
      if (size > cap) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** The chart, the tempo and the loop as the characters that go after `#/s/`. */
export async function encodeShare(shared: SharedChart): Promise<string> {
  const wire: Wire = { c: shared.chart };
  if (shared.bpm !== undefined) wire.t = shared.bpm;
  if (shared.loop) wire.l = shared.loop;
  const bytes = new TextEncoder().encode(JSON.stringify(wire));
  if (!canCompress()) return "0" + toBase64Url(bytes);
  const deflated = await through(bytes, new CompressionStream("deflate-raw"), SHARE_MAX_BYTES);
  return deflated ? "1" + toBase64Url(deflated) : "0" + toBase64Url(bytes);
}

/**
 * What a link says it holds, or null when it holds nothing we will accept.
 * Null covers every failure the same way on purpose: a truncated link, a
 * corrupted one and a hostile one all mean the same thing to a drummer, which
 * is that this link does not open.
 */
export async function decodeShare(payload: string): Promise<SharedChart | null> {
  if (!payload || payload.length > SHARE_MAX_CHARS) return null;
  const version = payload[0];
  if (version !== "0" && version !== "1") return null;
  const bytes = fromBase64Url(payload.slice(1));
  if (!bytes) return null;

  let json: Uint8Array | null = bytes;
  if (version === "1") {
    if (!canCompress()) return null;
    json = await through(bytes, new DecompressionStream("deflate-raw"), SHARE_MAX_BYTES);
  }
  if (!json || json.length > SHARE_MAX_BYTES) return null;

  let wire: Wire;
  try {
    wire = JSON.parse(new TextDecoder().decode(json)) as Wire;
  } catch {
    return null;
  }
  if (!wire || typeof wire !== "object") return null;

  const chart = wire.c as Chart | undefined;
  if (!chart || typeof chart !== "object") return null;
  // The same validator that guards localStorage, which runs the engraver's eight
  // rules. Checked under the rights the document claims: a chart is stamped as
  // imported when it is saved, not while it is being read.
  const source = (chart as Chart).rights?.source === "imported" ? "imported" : "original";
  const record = validatePrivateChartRecord({
    id: (chart as Chart).id,
    title: (chart as Chart).title,
    chart,
    rightsSource: source,
    updatedAt: 1,
    deletedAt: null,
  });
  if (!record) return null;

  const out: SharedChart = { chart: record.chart };
  if (typeof wire.t === "number" && Number.isFinite(wire.t) && wire.t >= 20 && wire.t <= 400) out.bpm = Math.round(wire.t);
  // A loop past the end of its own chart is not a loop: "bars 50 to 60" on a two-bar chart said so on the arrival screen.
  const loop = validLoop(wire.l);
  if (loop && loop.b < record.chart.bars.length) out.loop = loop;
  return out;
}

/** A loop is two bar numbers and two optional beats, all whole and in order, or it is not a loop. */
function validLoop(value: unknown): LoopRange | null {
  if (!value || typeof value !== "object") return null;
  const { a, b, aBeat, bBeat } = value as Record<string, unknown>;
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 10_000;
  if (!whole(a) || !whole(b) || b < a) return null;
  const out: LoopRange = { a, b };
  if (whole(aBeat)) out.aBeat = aBeat;
  if (whole(bBeat)) out.bBeat = bBeat;
  return out;
}
