import { NextRequest, NextResponse } from "next/server";
import { createDb } from "@gr/db";
import { getOrCreatePersonalKb, listLibraryPage, InvalidCursorError } from "@gr/db/queries";
import { resolveAuth } from "../../../lib/clerk-auth.js";

/** Paginated, tag-filtered browse of the caller's personal library (newest first). */
export async function GET(req: NextRequest) {
  const { db } = createDb();
  const principal = await resolveAuth(db, req);
  if (!principal) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const params = new URL(req.url).searchParams;
  const tags = [...new Set((params.get("tags") ?? "").split(",").map((t) => t.trim()).filter(Boolean))];
  const cursor = params.get("cursor") || null;
  const rawLimit = params.get("limit");
  let limit: number | undefined;
  if (rawLimit !== null && rawLimit !== "") {
    if (!/^\d+$/.test(rawLimit)) return NextResponse.json({ error: "limit must be a number" }, { status: 400 });
    limit = Number(rawLimit);
  }

  const kbId = await getOrCreatePersonalKb(db, principal.userId);
  try {
    return NextResponse.json(await listLibraryPage(db, kbId, { tags, cursor, limit }));
  } catch (err) {
    if (err instanceof InvalidCursorError) return NextResponse.json({ error: "invalid cursor" }, { status: 400 });
    throw err;
  }
}
