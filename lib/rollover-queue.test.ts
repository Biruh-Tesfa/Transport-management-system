import test from "node:test";
import assert from "node:assert/strict";
import { planRolloverQueueTransfer } from "./rollover-queue.ts";

test("re-queues an assigned vehicle on the same route at the end of the queue", () => {
  const plan = planRolloverQueueTransfer({
    sourceRouteId: "RT-BDR-ADD",
    targetRouteId: "RT-BDR-ADD",
    sourceStatus: "ASSIGNED",
    targetStatus: "ASSIGNED",
  });
  assert.deepEqual(plan, {
    targetRouteId: "RT-BDR-ADD",
    releaseSource: false,
    appendTargetWaiting: true,
    finalStatus: "WAITING",
  });
});

test("leaves an already waiting vehicle untouched", () => {
  const plan = planRolloverQueueTransfer({
    sourceRouteId: "RT-BDR-ADD",
    targetRouteId: "RT-BDR-ADD",
    sourceStatus: "WAITING",
    targetStatus: "WAITING",
  });
  assert.equal(plan.releaseSource, false);
  assert.equal(plan.appendTargetWaiting, false);
  assert.equal(plan.finalStatus, "WAITING");
});

test("inserts a waiting queue entry when no queue row exists yet", () => {
  const plan = planRolloverQueueTransfer({
    sourceRouteId: "RT-BDR-ADD",
    targetRouteId: "RT-BDR-ADD",
    sourceStatus: null,
    targetStatus: null,
  });
  assert.equal(plan.releaseSource, false);
  assert.equal(plan.appendTargetWaiting, true);
  assert.equal(plan.finalStatus, "WAITING");
});

test("moves an assigned vehicle to the reverse route queue", () => {
  const plan = planRolloverQueueTransfer({
    sourceRouteId: "RT-BDR-GDR",
    targetRouteId: "RT-GDR-BDR",
    sourceStatus: "ASSIGNED",
    targetStatus: null,
  });
  assert.deepEqual(plan, {
    targetRouteId: "RT-GDR-BDR",
    releaseSource: true,
    appendTargetWaiting: true,
    finalStatus: "WAITING",
  });
});

test("does not duplicate a vehicle already waiting on the reverse route", () => {
  const plan = planRolloverQueueTransfer({
    sourceRouteId: "RT-BDR-GDR",
    targetRouteId: "RT-GDR-BDR",
    sourceStatus: "ASSIGNED",
    targetStatus: "WAITING",
  });
  assert.equal(plan.releaseSource, true);
  assert.equal(plan.appendTargetWaiting, false);
  assert.equal(plan.finalStatus, "WAITING");
});

test("preserves an active assignment on the reverse route", () => {
  const plan = planRolloverQueueTransfer({
    sourceRouteId: "RT-BDR-GDR",
    targetRouteId: "RT-GDR-BDR",
    sourceStatus: "ASSIGNED",
    targetStatus: "ASSIGNED",
  });
  assert.equal(plan.releaseSource, true);
  assert.equal(plan.appendTargetWaiting, false);
  assert.equal(plan.finalStatus, "ASSIGNED");
});

test("re-queues a vehicle previously marked off-queue", () => {
  const plan = planRolloverQueueTransfer({
    sourceRouteId: "RT-BDR-GDR",
    targetRouteId: "RT-GDR-BDR",
    sourceStatus: "ASSIGNED",
    targetStatus: "OFF_QUEUE",
  });
  assert.equal(plan.releaseSource, true);
  assert.equal(plan.appendTargetWaiting, true);
  assert.equal(plan.finalStatus, "WAITING");
});

test("never auto-queues a vehicle under maintenance", () => {
  const sourceMaintenance = planRolloverQueueTransfer({
    sourceRouteId: "RT-BDR-GDR",
    targetRouteId: "RT-GDR-BDR",
    sourceStatus: "MAINTENANCE",
    targetStatus: null,
  });
  assert.equal(sourceMaintenance.releaseSource, false);
  assert.equal(sourceMaintenance.appendTargetWaiting, false);
  assert.equal(sourceMaintenance.finalStatus, "MAINTENANCE");

  const targetMaintenance = planRolloverQueueTransfer({
    sourceRouteId: "RT-BDR-GDR",
    targetRouteId: "RT-GDR-BDR",
    sourceStatus: "ASSIGNED",
    targetStatus: "MAINTENANCE",
  });
  assert.equal(targetMaintenance.releaseSource, true);
  assert.equal(targetMaintenance.appendTargetWaiting, false);
  assert.equal(targetMaintenance.finalStatus, "MAINTENANCE");
});
