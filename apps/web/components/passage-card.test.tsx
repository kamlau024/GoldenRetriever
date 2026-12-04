import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { PassageCard } from "./passage-card.js";

describe("PassageCard", () => {
  it("renders Markdown as elements", () => {
    const { container } = render(<PassageCard n={1} content="**bold** and _it_" open />);
    expect(container.querySelector("strong")?.textContent).toBe("bold");
    expect(container.textContent).not.toContain("**");
  });

  it("does not render images or data URIs", () => {
    const { container } = render(<PassageCard n={1} content="![x](data:image/png;base64,AAA)" open />);
    expect(container.querySelector("img")).toBeNull();
  });

  it("neutralizes javascript: links and raw HTML", () => {
    const { container } = render(<PassageCard n={1} content={"[x](javascript:alert(1))\n\n<script>alert(2)</script>"} open />);
    for (const a of container.querySelectorAll("[href]")) expect(a.getAttribute("href")!.startsWith("javascript:")).toBe(false);
    expect(container.querySelector("script")).toBeNull();
  });

  it("opens links safely in a new tab", () => {
    render(<PassageCard n={1} content="[ok](https://example.com)" open />);
    const a = screen.getByRole("link", { name: "ok" });
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("labels the card Citation N", () => {
    render(<PassageCard n={3} content="hello" open />);
    expect(screen.getByText("Citation 3")).toBeTruthy();
  });
});
