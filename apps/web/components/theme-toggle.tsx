"use client";
import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

const subscribe = () => () => {};

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  // The server can't know the theme, so render it only after hydration.
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const isDark = hydrated && resolvedTheme === "dark";
  return (
    <Button variant="ghost" aria-label="Toggle theme" className="size-9 p-0"
      onClick={() => setTheme(isDark ? "light" : "dark")}>
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}
