import { describe, it, expect } from "vitest";
import { withoutSignInParams, hasLinkSignIn, linkError } from "./auth";

describe("hasLinkSignIn", () => {
  it("spots the tokens a sign-in link puts in the URL", () => {
    expect(hasLinkSignIn("https://app.example/#access_token=abc&refresh_token=def&type=magiclink")).toBe(true);
    expect(hasLinkSignIn("https://app.example/#/chart/x&token_hash=abc")).toBe(true);
  });

  it("spots the error a failed link redirects back with", () => {
    expect(hasLinkSignIn("https://app.example/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toBe(true);
    expect(hasLinkSignIn("https://app.example/#/account&error=server_error")).toBe(true);
  });

  it("sees the PKCE code and the error, both of which arrive in the query string", () => {
    expect(hasLinkSignIn("https://app.example/?code=abc")).toBe(true);
    expect(hasLinkSignIn("https://app.example/?code=abc#/")).toBe(true);
    expect(hasLinkSignIn("https://app.example/?error=access_denied&error_code=otp_expired")).toBe(true);
  });

  it("leaves ordinary routes alone, including the ones with code or error in a chart name", () => {
    expect(hasLinkSignIn("https://app.example/")).toBe(false);
    expect(hasLinkSignIn("https://app.example/#/")).toBe(false);
    expect(hasLinkSignIn("https://app.example/#/chart/eighth-note-groove")).toBe(false);
    // "code" needs a delimiter and an equals sign to count, so neither of these is a sign-in.
    expect(hasLinkSignIn("https://app.example/#/chart/my-code-chart")).toBe(false);
    expect(hasLinkSignIn("https://app.example/#/chart/error-handling")).toBe(false);
  });
});

describe("linkError", () => {
  it("reads the error code, falling back to the error, from the query and the fragment alike", () => {
    expect(linkError("https://app.example/#error=access_denied&error_code=otp_expired")).toBe("otp_expired");
    expect(linkError("https://app.example/#error=server_error")).toBe("server_error");
    expect(linkError("https://app.example/#/account&error_code=otp_expired")).toBe("otp_expired");
    // PKCE puts a refused link's error in the query, where the old fragment-only reader never looked.
    expect(linkError("https://app.example/?error=access_denied&error_code=otp_expired")).toBe("otp_expired");
    expect(linkError("https://app.example/?error=server_error#/")).toBe("server_error");
    expect(linkError("https://app.example/#access_token=abc")).toBeNull();
    expect(linkError("https://app.example/?code=abc")).toBeNull();
    expect(linkError("https://app.example/")).toBeNull();
  });
});

describe("withoutSignInParams", () => {
  it("takes the sign-in parameters out and leaves everything else", () => {
    expect(withoutSignInParams("?code=abc")).toBe("");
    expect(withoutSignInParams("?error=access_denied&error_code=otp_expired")).toBe("");
    expect(withoutSignInParams("?code=abc&ref=poster")).toBe("?ref=poster");
    expect(withoutSignInParams("?ref=poster")).toBe("?ref=poster");
    expect(withoutSignInParams("")).toBe("");
  });
});
