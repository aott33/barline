import { describe, it, expect } from "vitest";
import { hasLinkSignIn } from "./auth";

describe("hasLinkSignIn", () => {
  it("spots the tokens a sign-in link or a code exchange puts in the URL", () => {
    expect(hasLinkSignIn("https://app.example/#access_token=abc&refresh_token=def&type=magiclink")).toBe(true);
    expect(hasLinkSignIn("https://app.example/?code=abc")).toBe(true);
    expect(hasLinkSignIn("https://app.example/#/chart/x&token_hash=abc")).toBe(true);
  });

  it("leaves ordinary routes alone", () => {
    expect(hasLinkSignIn("https://app.example/")).toBe(false);
    expect(hasLinkSignIn("https://app.example/#/")).toBe(false);
    expect(hasLinkSignIn("https://app.example/#/chart/eighth-note-groove")).toBe(false);
    expect(hasLinkSignIn("https://app.example/#/chart/my-code-chart")).toBe(false);
  });
});
