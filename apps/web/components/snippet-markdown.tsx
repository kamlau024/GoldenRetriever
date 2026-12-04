"use client";
import type { ComponentPropsWithoutRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { safeHref } from "@/components/chat";

type AnchorProps = ComponentPropsWithoutRef<"a"> & { node?: unknown };

function SnippetLink({ node: _node, href, children }: AnchorProps) {
  return <a href={safeHref(href ?? null)} target="_blank" rel="noopener noreferrer">{children}</a>;
}

/** Render a chunk snippet as markdown (bold, lists, headings, code). No images, no raw HTML; links go
 *  through safeHref. Shared by chat citation popups and the Library passage cards. */
export function SnippetMarkdown({ children }: { children: string }) {
  return (
    <div className="mt-1 space-y-1 text-sm text-muted-foreground [&_a]:underline [&_code]:rounded [&_code]:bg-black/10 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.85em] dark:[&_code]:bg-white/15 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-0 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-black/10 [&_pre]:p-2 dark:[&_pre]:bg-white/10 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5">
      <ReactMarkdown remarkPlugins={[remarkGfm]} disallowedElements={["img"]} components={{ a: SnippetLink }}>{children}</ReactMarkdown>
    </div>
  );
}
