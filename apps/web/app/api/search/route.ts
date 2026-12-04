import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { createDb, schema } from "@gr/db";
import { getLibraryDocsByIds } from "@gr/db/queries";
import type { SearchDoc, SearchPassage } from "../../../lib/library-types.js";
import { resolveAuth } from "../../../lib/clerk-auth.js";
import { resolveSearchRetriever } from "../../../lib/search-service.js";

export async function POST(req: NextRequest) {
  const { db } = createDb();
  const principal = await resolveAuth(db, req);
  if (!principal) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { kbId, query } = await req.json() as { kbId: string; query: string };
  if (!kbId || !query) return NextResponse.json({ error: "kbId and query required" }, { status: 400 });

  const member = await db.select().from(schema.kbMembers)
    .where(and(eq(schema.kbMembers.kbId, kbId), eq(schema.kbMembers.userId, principal.userId)));
  if (!member[0]) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const hits = await resolveSearchRetriever(db).retrieve(kbId, query, { mode: "relevant" });

  // Group passages by document; first appearance = best match, so Map order is card order.
  const passagesByDoc = new Map<string, SearchPassage[]>();
  for (const h of hits) {
    const list = passagesByDoc.get(h.documentId) ?? [];
    list.push({ chunkId: h.chunkId, content: h.content });
    passagesByDoc.set(h.documentId, list);
  }
  const rows = await getLibraryDocsByIds(db, kbId, [...passagesByDoc.keys()]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const documents: SearchDoc[] = [];
  for (const [docId, passages] of passagesByDoc) {
    const row = byId.get(docId);
    if (row) documents.push({ ...row, passages });
  }
  return NextResponse.json({ documents });
}
