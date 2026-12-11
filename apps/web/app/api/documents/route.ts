import { NextRequest, NextResponse } from "next/server";
import { createDb } from "@gr/db";
import { getOrCreatePersonalKb, listLibraryPage, getLibraryFacets, InvalidCursorError } from "@gr/db/queries";
import { STATUS_VALUES, TYPE_VALUES, type DocStatus, type SourceType } from "@gr/core";
import { resolveAuth } from "../../../lib/clerk-auth.js";

/** A comma-separated query parameter: trimmed, blanks dropped, deduplicated. */
const list = (value: string | null) => [...new Set((value ?? "").split(",").map((v) => v.trim()).filter(Boolean))];
const allIn = <T extends string>(values: string[], allowed: readonly T[]): values is T[] =>
  values.every((v) => (allowed as readonly string[]).includes(v));

/** Paginated browse of the caller's personal library (newest first), filtered by tags, status and
 *  type. The first page also carries whole-library counts for the filter panel. */
export async function GET(req: NextRequest) {
  const { db } = createDb();
  const principal = await resolveAuth(db, req);
  if (!principal) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const params = new URL(req.url).searchParams;
  const tags = list(params.get("tags"));
  const status = list(params.get("status"));
  const type = list(params.get("type"));
  if (!allIn<DocStatus>(status, STATUS_VALUES) || !allIn<SourceType>(type, TYPE_VALUES)) {
    return NextResponse.json({ error: "invalid filter" }, { status: 400 });
  }
  const cursor = params.get("cursor") || null;
  const rawLimit = params.get("limit");
  let limit: number | undefined;
  if (rawLimit !== null && rawLimit !== "") {
    if (!/^\d+$/.test(rawLimit)) return NextResponse.json({ error: "limit must be a number" }, { status: 400 });
    limit = Number(rawLimit);
  }

  const kbId = await getOrCreatePersonalKb(db, principal.userId);
  try {
    const page = await listLibraryPage(db, kbId, { tags, status, type, cursor, limit });
    return NextResponse.json(cursor ? page : { ...page, facets: await getLibraryFacets(db, kbId) });
  } catch (err) {
    if (err instanceof InvalidCursorError) return NextResponse.json({ error: "invalid cursor" }, { status: 400 });
    throw err;
  }
}
