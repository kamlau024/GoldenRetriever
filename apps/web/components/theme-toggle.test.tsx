import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import { renderToString } from "react-dom/server";

const setTheme = vi.fn();
let theme = "light";
vi.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme: theme, setTheme }) }));
import { ThemeToggle } from "./theme-toggle.js";

describe("ThemeToggle", () => {
  it("switches to dark when currently light", () => {
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole("button", { name: /theme/i }));
    expect(setTheme).toHaveBeenCalledWith("dark");
  });

  it("server-renders the same icon whatever the theme, so hydration matches", () => {
    theme = "dark";
    const html = renderToString(<ThemeToggle />);
    theme = "light";
    expect(html).toBe(renderToString(<ThemeToggle />));
  });
});
