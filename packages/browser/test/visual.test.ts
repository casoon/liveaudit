import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Report } from "../src/report.ts";
import { mergeReports, toRgba } from "../src/visual.ts";

const leer = (): Report => ({
  findings: [],
  rule_runs: [],
  summary: {
    fail: 0,
    review: 0,
    pass: 0,
    untested: 0,
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    rules_not_run: 0,
  },
});

describe("visuelle Prüfung", () => {
  it("hängt Befunde und Regelläufe an und addiert die Zusammenfassung", () => {
    const basis = leer();
    basis.summary.fail = 1;
    basis.summary.rules_not_run = 2;
    const visuell = leer();
    visuell.findings.push({
      rule_id: "visual/fixed-obscures-content",
      outcome: "fail",
      severity: "medium",
      message: "m",
    });
    visuell.rule_runs.push({
      rule_id: "visual/blank-viewport",
      not_run: "capability_missing",
      findings: 0,
    });
    visuell.summary.fail = 1;
    visuell.summary.rules_not_run = 1;

    const r = mergeReports(basis, visuell);
    assert.equal(r.findings.length, 1);
    assert.equal(r.rule_runs[0]?.not_run, "capability_missing");
    assert.equal(r.summary.fail, 2);
    assert.equal(r.summary.rules_not_run, 3);
    assert.equal(basis.summary.fail, 1, "der Regelbericht bleibt unverändert");
  });

  it("reicht fertiges RGBA unverändert durch", async () => {
    const shot = { width: 1, height: 1, rgba: new Uint8Array(4) };
    assert.equal(await toRgba(shot), shot);
  });
});
