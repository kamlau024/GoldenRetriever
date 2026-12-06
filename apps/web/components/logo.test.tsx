import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Logo, LogoMark } from "./logo.js";

describe("Logo", () => {
  it("renders the wordmark and an svg mark", () => {
    const { container } = render(<Logo />);
    expect(screen.getByText("GoldenRetriever")).toBeTruthy();
    expect(container.querySelector("svg")).toBeTruthy();
  });
  it("LogoMark renders just the svg", () => {
    const { container } = render(<LogoMark />);
    expect(container.querySelector("svg")).toBeTruthy();
  });
  it("shows the version in a pill under the wordmark, right-aligned to it", () => {
    process.env.NEXT_PUBLIC_APP_VERSION = "v1.0.0.40";
    render(<Logo />);
    const pill = screen.getByText("v1.0.0.40");
    const name = screen.getAllByText("GoldenRetriever").at(-1)!;
    expect(name.nextElementSibling).toBe(pill);
    expect(pill.parentElement!.className).toContain("flex-col");
    expect(pill.parentElement!.className).toContain("items-end");
    expect(pill.className).toContain("rounded-full");
  });
});
