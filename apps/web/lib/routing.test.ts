import { describe, it, expect } from "vitest";
import { signedOutRedirect, PUBLIC_ROUTES } from "./routing.js";

describe("signedOutRedirect", () => {
  it("sends signed-out visitors of the front door to the home page", () => {
    expect(signedOutRedirect("/")).toBe("/about");
  });
  it("sends signed-out visitors of other protected pages to sign-in", () => {
    expect(signedOutRedirect("/chat")).toBe("/sign-in");
    expect(signedOutRedirect("/settings")).toBe("/sign-in");
  });
  it("keeps the home page public", () => {
    expect(PUBLIC_ROUTES).toContain("/about");
  });
});
