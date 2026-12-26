/**
 * Queue transitions when a vehicle's trip expires at the daily service-day
 * rollover. Shared by the database rollover job and the browser demo store so
 * both paths return vehicles to a waiting queue in exactly the same way.
 */

export type RolloverQueueStatus =
  | "WAITING"
  | "ASSIGNED"
  | "MAINTENANCE"
  | "OFF_QUEUE";

export type RolloverQueuePlan = {
  targetRouteId: string;
  releaseSource: boolean;
  appendTargetWaiting: boolean;
  finalStatus: RolloverQueueStatus | null;
};

export function planRolloverQueueTransfer(input: {
  sourceRouteId: string;
  targetRouteId: string;
  sourceStatus: RolloverQueueStatus | null;
  targetStatus: RolloverQueueStatus | null;
}): RolloverQueuePlan {
  const { sourceRouteId, targetRouteId, sourceStatus, targetStatus } = input;
  const movingRoutes = targetRouteId !== sourceRouteId;

  // A vehicle under maintenance must never be auto-queued. If it is under
  // maintenance on the source route it stays there; if it is under maintenance
  // on the destination route, only the expired source assignment is released.
  if (sourceStatus === "MAINTENANCE" || targetStatus === "MAINTENANCE") {
    return {
      targetRouteId,
      releaseSource:
        movingRoutes &&
        (sourceStatus === "ASSIGNED" || sourceStatus === "WAITING"),
      appendTargetWaiting: false,
      finalStatus:
        sourceStatus === "MAINTENANCE" || !movingRoutes
          ? sourceStatus
          : targetStatus,
    };
  }

  if (!movingRoutes) {
    if (sourceStatus === "WAITING") {
      return {
        targetRouteId,
        releaseSource: false,
        appendTargetWaiting: false,
        finalStatus: "WAITING",
      };
    }
    return {
      targetRouteId,
      releaseSource: false,
      appendTargetWaiting: true,
      finalStatus: "WAITING",
    };
  }

  // The expired vehicle leaves the source route queue and joins the reverse
  // route queue. Preserve an existing waiting or active assignment there.
  const preserveTarget =
    targetStatus === "WAITING" || targetStatus === "ASSIGNED";
  return {
    targetRouteId,
    releaseSource:
      sourceStatus === "ASSIGNED" || sourceStatus === "WAITING",
    appendTargetWaiting: !preserveTarget,
    finalStatus: preserveTarget ? targetStatus : "WAITING",
  };
}
