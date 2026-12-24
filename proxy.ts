import { NextResponse, type NextRequest } from "next/server";

type Session = { role: string; id: number };

function readSession(req: NextRequest): Session | null {
  const raw = req.cookies.get("staff_session")?.value;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Session;
  } catch {
    return null;
  }
}

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const session = readSession(request);

  // protect staff routes
  if (pathname.startsWith("/admin")) {
    if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
      return NextResponse.redirect(new URL("/sign-in", request.url));
    }
  }
  if (pathname.startsWith("/super-admin")) {
    if (!session || session.role !== "super_admin") {
      return NextResponse.redirect(new URL("/sign-in", request.url));
    }
  }
  if (pathname.startsWith("/driver-page")) {
    if (!session || session.role !== "driver") {
      return NextResponse.redirect(new URL("/sign-in", request.url));
    }
  }

  // redirect signed-in staff away from home to their dashboard
  if (pathname === "/" && session) {
    if (session.role === "super_admin") return NextResponse.redirect(new URL("/super-admin", request.url));
    if (session.role === "admin") return NextResponse.redirect(new URL("/admin", request.url));
    if (session.role === "driver") return NextResponse.redirect(new URL("/driver-page", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};