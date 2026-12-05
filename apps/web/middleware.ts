import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { PUBLIC_ROUTES, signedOutRedirect } from "./lib/routing";

// Public at the middleware level:
//  - the home page (/about) and auth pages
//  - ALL /api/* routes self-authenticate via resolveAuth (they return their own 401 JSON,
//    not an HTML redirect), so the middleware must not gate them.
const isPublic = createRouteMatcher(PUBLIC_ROUTES);

export default clerkMiddleware(async (auth, req) => {
  if (isPublic(req)) return;
  // Protected pages: redirect signed-out visitors explicitly (clerk's auth.protect()
  // returns 404 here rather than redirecting).
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.redirect(new URL(signedOutRedirect(req.nextUrl.pathname), req.url));
  }
});

export const config = {
  matcher: ["/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|png|svg|ico)).*)", "/(api|trpc)(.*)"],
};
