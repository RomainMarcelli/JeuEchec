---
name: echec-analysis-ops
description: Improve post-game move analysis and quality labeling in Echec Pro. Use when tuning centipawn thresholds, suggestion text, variant quality, move classification, chart behavior, or analysis performance.
---

# Echec Analysis Ops

Use this skill to evolve analysis quality for training scenarios.

## Execute Analysis Workflow

1. Inspect `lib/chess/analysis.ts` for pipeline flow and eval perspective handling.
2. Inspect `lib/chess/classification.ts` for move category heuristics.
3. Tune thresholds with deterministic rules and explicit comments.
4. Validate generated labels and suggestion text on several game traces.
5. Confirm API and UI stay compatible with `MoveAnalysis` type.

## Performance Rules

- Keep analysis request queueing stable.
- Limit engine depth/movetime tradeoffs for acceptable UX.
- Preserve progress reporting for long games.

## Load References On Demand

- Classification policy: `references/classification-policy.md`
- Analysis pipeline notes: `references/pipeline-notes.md`
