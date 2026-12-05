/** Where signed-out visitors may go, and where they are sent from protected pages. */
export const PUBLIC_ROUTES = ["/about", "/sign-in(.*)", "/sign-up(.*)", "/api/(.*)"];

/** The front door shows the home page; any other protected page asks for sign-in. */
export function signedOutRedirect(pathname: string): string {
  return pathname === "/" ? "/about" : "/sign-in";
}
