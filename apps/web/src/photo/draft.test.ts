// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { PrivateChartRecord } from "../sync/backend";
import { newChartDocument } from "../myCharts";
import { clearDrafts, holdDraft, peekDraft, takeDraft } from "./draft";

/**
 * The drafts shelf: a chart read from a photo waits here until Save, and
 * never in storage. What matters is that peeking leaves it and taking
 * empties the shelf, so a save writes it once and a reload has nothing.
 */

const ID = "44444444-0000-0000-0000-000000000004";
const record = (id = ID): PrivateChartRecord => ({ id, title: "From a photo", chart: newChartDocument(id, "From a photo"), rightsSource: "imported", updatedAt: 1, deletedAt: null });

afterEach(clearDrafts);

describe("the drafts shelf", () => {
  it("has nothing until a draft is put on it", () => {
    expect(peekDraft(ID)).toBeNull();
    expect(takeDraft(ID)).toBeNull();
  });

  it("hands a draft back as many times as it is asked, until it is taken", () => {
    holdDraft(record());
    expect(peekDraft(ID)?.title).toBe("From a photo");
    expect(peekDraft(ID)?.title).toBe("From a photo");
    expect(takeDraft(ID)?.title).toBe("From a photo");
    expect(peekDraft(ID)).toBeNull();
  });

  it("holds one draft at a time, so a second photo replaces the first rather than piling up", () => {
    const other = "55555555-0000-0000-0000-000000000005";
    holdDraft(record());
    holdDraft(record(other));
    expect(peekDraft(ID)).toBeNull();
    expect(peekDraft(other)).not.toBeNull();
    holdDraft({ ...record(other), title: "Read again" });
    expect(peekDraft(other)?.title).toBe("Read again");
  });

  it("keeps nothing in storage, which is the whole point", () => {
    holdDraft(record());
    expect(localStorage.getItem("barline.charts.v1")).toBeNull();
  });
});
