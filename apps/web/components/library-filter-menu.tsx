"use client";
import { useState } from "react";
import { ListFilter, X } from "lucide-react";
import { STATUS_VALUES, TYPE_VALUES, type LibraryFacets, type LibraryFilters } from "@gr/core";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";

const LABELS: Record<string, string> = {
  ready: "Ready", failed: "Failed", pending: "Pending", processing: "Processing", queued: "Queued",
  text: "Text", url: "URL", file: "File",
};
const GROUPS = [
  { key: "status", title: "Status", values: STATUS_VALUES as readonly string[] },
  { key: "type", title: "Type", values: TYPE_VALUES as readonly string[] },
] as const;
type Draft = Record<"status" | "type", string[]>;

/** The Filter button, its Cancel/Apply panel, and a removable pill per applied value. */
export function LibraryFilterMenu({ filters, facets, onChange }: {
  filters: LibraryFilters; facets: LibraryFacets; onChange: (next: LibraryFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(filters);
  const applied: Draft = filters;

  // Each opening starts from what is applied, so abandoned checks don't linger.
  const onOpenChange = (next: boolean) => {
    if (next) setDraft(filters);
    setOpen(next);
  };
  const toggle = (key: keyof Draft, value: string) =>
    setDraft((d) => ({ ...d, [key]: d[key].includes(value) ? d[key].filter((v) => v !== value) : [...d[key], value] }));
  const apply = () => {
    const next = Object.fromEntries(GROUPS.map((g) => [g.key, g.values.filter((v) => draft[g.key].includes(v))])) as Draft;
    if (GROUPS.some((g) => next[g.key].join() !== applied[g.key].join())) onChange(next as LibraryFilters);
    setOpen(false);
  };
  const remove = (key: keyof Draft, value: string) =>
    onChange({ ...filters, [key]: applied[key].filter((v) => v !== value) });

  const options = GROUPS.map((g) => {
    const counts = facets[g.key] as Record<string, number | undefined>;
    return { ...g, values: g.values.filter((v) => counts[v] || applied[g.key].includes(v)), counts };
  }).filter((g) => g.values.length);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger render={<Button size="sm" variant="outline"><ListFilter aria-hidden className="size-3.5" />Filter</Button>} />
        <PopoverContent align="start" className="w-56">
          <div className="space-y-3">
            {options.map((g) => (
              <fieldset key={g.key} className="space-y-1">
                <legend className="mb-1 text-xs font-semibold text-muted-foreground">{g.title}</legend>
                {g.values.map((v) => (
                  <label key={v} className="flex min-h-8 cursor-pointer items-center gap-2">
                    <input type="checkbox" className="size-4 accent-primary" checked={draft[g.key].includes(v)} onChange={() => toggle(g.key, v)} />
                    {LABELS[v]} ({g.counts[v] ?? 0})
                  </label>
                ))}
              </fieldset>
            ))}
            <div className="flex justify-end gap-2 border-t border-border pt-2">
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button size="sm" onClick={apply}>Apply</Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
      {GROUPS.flatMap((g) => applied[g.key].map((v) => (
        <span key={`${g.key}:${v}`} className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs text-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
          {LABELS[v]}
          <button type="button" onClick={() => remove(g.key, v)} aria-label={`Remove ${LABELS[v]} filter`} className="rounded-full p-0.5 outline-none hover:bg-amber-200/70 focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-amber-900">
            <X aria-hidden className="size-3" />
          </button>
        </span>
      )))}
    </div>
  );
}
