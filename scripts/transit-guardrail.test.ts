import { describe, expect, it } from "vitest";
import { evaluateLiveGuardrail, type ActiveModel, type LiveScoreStats } from "./transit-guardrail";

const activeSubway: ActiveModel = { versionId: "lgbm-v2", system: "subway", promotedAt: "2026-12-13T18:00:00Z" };

const healthyStats = (over: Partial<LiveScoreStats> = {}): LiveScoreStats => ({
  n: 1200,
  baseMae: 47.0,
  modelMae: 43.2,
  modelSigned: -1.2,
  legs4PlusN: 300,
  legs4PlusBaseMae: 51.5,
  legs4PlusModelMae: 48.8,
  latestScoredAt: "2026-12-13T21:00:00Z",
  ...over,
});

describe("live transit guardrail", () => {
  it("keeps active model when live sample size is below minimum", () => {
    const v = evaluateLiveGuardrail(activeSubway, healthyStats({ n: 250, modelMae: 95 }));
    expect(v.action).toBe("keep");
    expect(v.reason).toBe("insufficient_samples");
  });

  it("keeps active model when overall MAE and 4+ leg MAE stay healthy", () => {
    const v = evaluateLiveGuardrail(activeSubway, healthyStats());
    expect(v.action).toBe("keep");
    expect(v.reason).toBe("healthy");
  });

  it("triggers automatic rollback when overall MAE regresses above threshold", () => {
    const v = evaluateLiveGuardrail(activeSubway, healthyStats({ baseMae: 46.8, modelMae: 50.7 }));
    expect(v.action).toBe("rollback");
    expect(v.reason).toBe("overall_mae_regression");
  });

  it("triggers automatic rollback on multi-stop stacking even if overall MAE looks borderline", () => {
    const v = evaluateLiveGuardrail(
      activeSubway,
      healthyStats({ baseMae: 46.8, modelMae: 48.0, legs4PlusN: 423, legs4PlusBaseMae: 51.57, legs4PlusModelMae: 74.27 }),
    );
    expect(v.action).toBe("rollback");
    expect(v.reason).toBe("multileg_stacking_regression");
  });
});
