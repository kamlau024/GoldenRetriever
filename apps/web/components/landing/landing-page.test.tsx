import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { vi } from "vitest";
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => null }));
import { LandingPage } from "./landing-page.js";

afterEach(cleanup);

describe("LandingPage", () => {
  it("tells the story: hero, how it works, four feature cards and the closing call", () => {
    render(<LandingPage signedIn={false} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/Save it once/);
    for (const name of ["It starts with a source", "You get an answer you can check", "One library search", "Tags that combine", "Chat with sources", "Memory you control", "Stop scrolling through bookmarks"]) {
      expect(screen.getByText(name)).toBeTruthy();
    }
    expect(document.querySelectorAll("article")).toHaveLength(4);
  });
  it("sends signed-out visitors to sign up", () => {
    render(<LandingPage signedIn={false} />);
    for (const a of screen.getAllByRole("link", { name: "Start your library" })) expect(a.getAttribute("href")).toBe("/sign-up");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/sign-in");
  });
  it("sends signed-in users to their library", () => {
    render(<LandingPage signedIn />);
    for (const a of screen.getAllByRole("link", { name: "Open your library" })) expect(a.getAttribute("href")).toBe("/");
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });
  it("draws the diagram and stops listening when it unmounts", () => {
    const remove = vi.spyOn(window, "removeEventListener");
    window.matchMedia = ((q: string) => ({ matches: false, media: q })) as unknown as typeof window.matchMedia;
    const { unmount } = render(<LandingPage signedIn={false} />);
    expect(document.querySelector("svg[data-map]")!.textContent).toContain("Your library");
    unmount();
    expect(remove.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(["scroll", "resize"]));
  });
  it("stays static for reduced motion", () => {
    window.matchMedia = ((q: string) => ({ matches: true, media: q })) as unknown as typeof window.matchMedia;
    const { container } = render(<LandingPage signedIn={false} />);
    expect(container.querySelector(".landing")!.classList.contains("motion")).toBe(false);
  });
});
