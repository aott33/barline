import { Frac, F } from "../src/rational";
describe("Frac", () => {
  it("normalises", () => { expect(F(2, 4).toString()).toBe("1/2"); expect(F(3, -6).toString()).toBe("-1/2"); });
  it("adds exactly", () => { expect(F(1, 3).add(F(1, 6)).eq(F(1, 2))).toBe(true); });
  it("triplet eighths sum to a quarter", () => { expect(F(1, 8).mul(F(2, 3)).mul(3).eq(F(1, 4))).toBe(true); });
  it("parses", () => { expect(Frac.parse("1/16").d).toBe(16); expect(() => Frac.parse("x")).toThrow(); });
});
