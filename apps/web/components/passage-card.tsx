"use client";
import { Collapsible } from "@base-ui/react/collapsible";
import { SnippetMarkdown } from "@/components/snippet-markdown";

/** A matched passage, slid open under a card's title row. No max height, no inner scroll. */
export function PassageCard({ n, content, open }: { n: number; content: string; open: boolean }) {
  return (
    <Collapsible.Root open={open}>
      <Collapsible.Panel className="h-[var(--collapsible-panel-height)] overflow-hidden opacity-100 transition-[height,opacity] duration-200 ease-out data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0 motion-reduce:transition-none">
        <div className="mt-2 rounded-md border border-amber-200 bg-amber-50/60 p-2 dark:border-amber-900/60 dark:bg-amber-950/30">
          <p className="text-xs font-medium text-amber-900 dark:text-amber-200">Citation {n}</p>
          <SnippetMarkdown>{content}</SnippetMarkdown>
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
