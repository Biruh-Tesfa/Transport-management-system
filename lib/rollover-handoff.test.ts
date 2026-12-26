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

test("returns a vehicle to its own source route queue by default", () => {
  assert.equal(
    resolveRolloverHandoffRoute("RT-BDR-GDR", ROUTES)?.routeId,
    "RT-BDR-GDR"
  );
  assert.equal(
    resolveRolloverHandoffRoute("RT-GDR-BDR", ROUTES)?.routeId,
    "RT-GDR-BDR"
  );
});

test("reverse-corridor handoff is available only as an explicit opt-in rule", () => {
  assert.equal(
    resolveRolloverHandoffRoute("RT-BDR-GDR", ROUTES, [reverseCorridorHandoff])?.routeId,
    "RT-GDR-BDR"
  );
  assert.equal(
    resolveRolloverHandoffRoute("RT-BDR-ADD", ROUTES, [reverseCorridorHandoff])?.routeId,
    "RT-BDR-ADD"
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

  // Explicit rules are tried in order; reverse-corridor wins when listed first.
  assert.equal(
    resolveRolloverHandoffRoute("RT-BDR-GDR", ROUTES, [
      reverseCorridorHandoff,
      firstOtherRoute,
    ])?.routeId,
    "RT-GDR-BDR"
  );
});
