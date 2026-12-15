// Pure server page — unwraps params and renders the client component.
// No "use client" here so Next.js can statically extract the route segment.
import RouteAdminClient from "./route-admin";

export const instant = false;

export default async function RouteAdminPage({
  params,
}: {
  params: Promise<{ routeId: string }>;
}) {
  const { routeId } = await params;
  return <RouteAdminClient routeId={routeId} />;
}
