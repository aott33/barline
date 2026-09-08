// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { newChartDocument } from "./myCharts";
import { SHARE_MAX_CHARS, decodeShare, encodeShare } from "./share";

const ID = "11111111-0000-0000-0000-000000000001";
const chart = () => newChartDocument(ID, "Lesson beat");

describe("a chart in a link", () => {
  it("comes back the same, with the tempo and the loop it travelled with", async () => {
    const payload = await encodeShare({ chart: chart(), bpm: 70, loop: { a: 0, b: 0 } });
    const back = await decodeShare(payload);
    expect(back!.chart).toEqual(chart());
    expect(back!.bpm).toBe(70);
    expect(back!.loop).toEqual({ a: 0, b: 0 });
    // A loop past the end of the chart it travels with is not a loop: the one-bar chart cannot loop bars 2 to 3.
    const past = await decodeShare(await encodeShare({ chart: chart(), loop: { a: 1, b: 2 } }));
    expect(past!.loop).toBeUndefined();
  });

  it("fits in a link a person can send", async () => {
    // The whole reason the chart travels in the fragment rather than through a server.
    const payload = await encodeShare({ chart: chart() });
    expect(payload.length).toBeLessThan(2_000);
  });

  it("carries no tempo or loop when none was set", async () => {
    const back = await decodeShare(await encodeShare({ chart: chart() }));
    expect(back!.bpm).toBeUndefined();
    expect(back!.loop).toBeUndefined();
  });
});

describe("a link is input from anyone", () => {
  const refuses = async (payload: string) => expect(await decodeShare(payload)).toBeNull();

  it("refuses nonsense, truncation and the wrong version", async () => {
    await refuses("");
    await refuses("9abc");
    await refuses("1not-base64!!");
    const good = await encodeShare({ chart: chart() });
    await refuses(good.slice(0, good.length - 8));
  });

  it("refuses a link longer than any real chart", async () => {
    await refuses("1" + "A".repeat(SHARE_MAX_CHARS));
  });

  it("refuses a document the engraver's rules reject", async () => {
    // Valid JSON, valid base64, and still not a chart: the same validator that guards
    // localStorage runs the nine rules, so this never reaches the screen.
    const bad = { c: { ...chart(), bars: [{ voices: [{ stem: "up", events: [{ dur: "1/4", notes: [{ drum: "nothing" }] }] }] }] } };
    const bytes = new TextEncoder().encode(JSON.stringify(bad));
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    await refuses("0" + btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
  });

  it("refuses a tempo or a loop that is not one, without losing the chart", async () => {
    const payload = await encodeShare({ chart: chart() });
    const back = await decodeShare(payload);
    expect(back).not.toBeNull();
    // Built by hand so the bad values cannot be normalised away on the way in.
    const hand = (wire: unknown) => {
      const bytes = new TextEncoder().encode(JSON.stringify(wire));
      let s = "";
      for (const b of bytes) s += String.fromCharCode(b);
      return "0" + btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    };
    const wild = await decodeShare(hand({ c: chart(), t: 99_999, l: { a: 5, b: 1 } }));
    expect(wild!.chart).toEqual(chart());
    expect(wild!.bpm).toBeUndefined();
    expect(wild!.loop).toBeUndefined();
  });

  it("refuses a small payload that would inflate without bound", async () => {
    // A zip bomb: a few hundred bytes of zeros deflates tiny and inflates to megabytes.
    const huge = new Uint8Array(4_000_000);
    const source = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(huge); c.close(); } });
    const deflated = await new Response(
      source.pipeThrough(new CompressionStream("deflate-raw") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>),
    ).arrayBuffer();
    const bytes = new Uint8Array(deflated);
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    await refuses("1" + btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
  });
});
