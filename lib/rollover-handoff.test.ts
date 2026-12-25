import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveRolloverHandoffRoute,
  reverseCorridorHandoff,
  type RolloverHandoffRoute,
  type RolloverHandoffRule,
} from "./rollover-handoff.ts";

const ROUTES: RolloverHandoffRoute[] = [
  {
    routeId: "RT-BDR-GDR",
    corridorId: "COR-BDR-GDR",
    originTerminalId: "BAHIRDAR",
    destinationTerminalId: "GONDAR",
  },
  {
    routeId: "RT-GDR-BDR",
    corridorId: "COR-BDR-GDR",
    originTerminalId: "GONDAR",
    destinationTerminalId: "BAHIRDAR",
  },
  {
    routeId: "RT-BDR-ADD",
    corridorId: "COR-BDR-ADD",
    originTerminalId: "BAHIRDAR",
    destinationTerminalId: "ADDIS_ABABA",
  },
  {
    routeId: "RT-BDR-ADD-COPY",
    corridorId: "COR-BDR-ADD",
    originTerminalId: "BAHIRDAR",
    destinationTerminalId: "ADDIS_ABABA",
  },
];

test("handoff prefers the reverse route in the same corridor", () => {
  assert.equal(
    resolveRolloverHandoffRoute("RT-BDR-GDR", ROUTES)?.routeId,
    "RT-GDR-BDR"
  );
  assert.equal(
    resolveRolloverHandoffRoute("RT-GDR-BDR", ROUTES)?.routeId,
    "RT-BDR-GDR"
  );
});

test("handoff falls back to the source route when no reverse route exists", () => {
  assert.equal(
    resolveRolloverHandoffRoute("RT-BDR-ADD", ROUTES)?.routeId,
    "RT-BDR-ADD"
  );
});

test("handoff ignores same-direction routes and unknown route ids", () => {
  assert.equal(
    reverseCorridorHandoff(
      {
        routeId: "RT-BDR-ADD",
        corridorId: "COR-BDR-ADD",
        originTerminalId: "BAHIRDAR",
        destinationTerminalId: "ADDIS_ABABA",
      },
      ROUTES
    ),
    undefined
  );
  assert.equal(resolveRolloverHandoffRoute("UNKNOWN", ROUTES), undefined);
});

test("handoff policy is extensible with custom ordered rules", () => {
  const firstOtherRoute: RolloverHandoffRule = (source, routes) =>
    routes.find((candidate) => candidate.routeId !== source.routeId);

  assert.equal(
    resolveRolloverHandoffRoute("RT-BDR-ADD", ROUTES, [firstOtherRoute])?.routeId,
    "RT-BDR-GDR"
  );

  // Reverse-corridor rule wins when it is earlier in the list.
  assert.equal(
    resolveRolloverHandoffRoute("RT-BDR-GDR", ROUTES, [
      reverseCorridorHandoff,
      firstOtherRoute,
    ])?.routeId,
    "RT-GDR-BDR"
  );
});
