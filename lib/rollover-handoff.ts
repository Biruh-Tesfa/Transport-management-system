/**
 * Route handoff policy for vehicles released by the daily service-day rollover.
 *
 * By default an expired trip's vehicle returns to its own source route queue.
 * Reverse-corridor handoff remains available as an explicit rule for deployments
 * that want it, but is not enabled by default. Keeping the policy as an ordered
 * rule list makes new handoff behaviors additive: add a rule to
 * ROLLOVER_HANDOFF_RULES, or pass custom rules to resolveRolloverHandoffRoute,
 * without touching the rollover callers.
 */

export type RolloverHandoffRoute = {
  routeId: string;
  corridorId: string;
  originTerminalId: string;
  destinationTerminalId: string;
};

export type RolloverHandoffRule = (
  source: RolloverHandoffRoute,
  routes: readonly RolloverHandoffRoute[]
) => RolloverHandoffRoute | undefined;

/** Reverse direction of the same corridor: A -> B hands off to B -> A. */
export function reverseCorridorHandoff(
  source: RolloverHandoffRoute,
  routes: readonly RolloverHandoffRoute[]
): RolloverHandoffRoute | undefined {
  return routes.find(
    (candidate) =>
      candidate.routeId !== source.routeId &&
      candidate.corridorId === source.corridorId &&
      candidate.originTerminalId === source.destinationTerminalId &&
      candidate.destinationTerminalId === source.originTerminalId
  );
}

export const ROLLOVER_HANDOFF_RULES: readonly RolloverHandoffRule[] = [];

/**
 * Returns the route whose queue should receive an expired trip's vehicle.
 * Rules are tried in order; if none match, the vehicle stays on its source
 * route. Returns undefined only when the source route is not in the catalog.
 */
export function resolveRolloverHandoffRoute(
  routeId: string,
  routes: readonly RolloverHandoffRoute[],
  rules: readonly RolloverHandoffRule[] = ROLLOVER_HANDOFF_RULES
): RolloverHandoffRoute | undefined {
  const source = routes.find((route) => route.routeId === routeId);
  if (!source) return undefined;

  for (const rule of rules) {
    const target = rule(source, routes);
    if (target) return target;
  }

  return source;
}
