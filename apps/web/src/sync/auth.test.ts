import { describe, it, expect } from "vitest";
import { hasLinkSignIn, linkError } from "./auth";

describe("hasLinkSignIn", () => {
  it("spots the tokens a sign-in link puts in the URL", () => {
    expect(hasLinkSignIn("https://app.example/#access_token=abc&refresh_token=def&type=magiclink")).toBe(true);
    expect(hasLinkSignIn("https://app.example/#/chart/x&token_hash=abc")).toBe(true);
  });

  it("spots the error a failed link redirects back with", () => {
    expect(hasLinkSignIn("https://app.example/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toBe(true);
    expect(hasLinkSignIn("https://app.example/#/account&error=server_error")).toBe(true);
  });

  it("leaves ordinary routes alone, and the query string, which the flow does not use", () => {
    expect(hasLinkSignIn("https://app.example/")).toBe(false);
    expect(hasLinkSignIn("https://app.example/#/")).toBe(false);
    expect(hasLinkSignIn("https://app.example/#/chart/eighth-note-groove")).toBe(false);
    expect(hasLinkSignIn("https://app.example/#/chart/my-code-chart")).toBe(false);
    expect(hasLinkSignIn("https://app.example/?code=abc")).toBe(false);
    expect(hasLinkSignIn("https://app.example/?error=abc#/")).toBe(false);
    expect(hasLinkSignIn("https://app.example/#/chart/error-handling")).toBe(false);
  });
});

describe("linkError", () => {
  it("reads the error code, falling back to the error, from the fragment only", () => {
    expect(linkError("https://app.example/#error=access_denied&error_code=otp_expired")).toBe("otp_expired");
    expect(linkError("https://app.example/#error=server_error")).toBe("server_error");
    expect(linkError("https://app.example/#/account&error_code=otp_expired")).toBe("otp_expired");
    expect(linkError("https://app.example/#access_token=abc")).toBeNull();
    expect(linkError("https://app.example/?error=x")).toBeNull();
    expect(linkError("https://app.example/")).toBeNull();
  });
});
