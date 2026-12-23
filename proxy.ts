import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

const isProtected = createRouteMatcher(["/admin(.*)", "/super-admin(.*)", "/driver-page(.*)"]);

export default clerkMiddleware(async (auth, req) => {
  const { sessionClaims, userId } = await auth();
  const role = (sessionClaims as { metadata?: { role?: string } } | null)?.metadata?.role;

  // Redirect signed-in staff to their dashboard on the home route
  if (req.nextUrl.pathname === "/" && userId) {
    if (role === "super_admin") return NextResponse.redirect(new URL("/super-admin", req.url));
    if (role === "admin") return NextResponse.redirect(new URL("/admin", req.url));
    if (role === "driver") return NextResponse.redirect(new URL("/driver-page", req.url));
  }

  if (isProtected(req)) {
    if (!userId) {
      return NextResponse.redirect(new URL("/sign-in", req.url));
    }
    // Block cross-role access
    if (req.nextUrl.pathname.startsWith("/admin") && role !== "admin" && role !== "super_admin") {
      return NextResponse.redirect(new URL("/", req.url));
    }
    if (req.nextUrl.pathname.startsWith("/super-admin") && role !== "super_admin") {
      return NextResponse.redirect(new URL("/", req.url));
    }
    if (req.nextUrl.pathname.startsWith("/driver-page") && role !== "driver") {
      return NextResponse.redirect(new URL("/", req.url));
    }
  }
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};