# JD Science: Marking accuracy and workload benchmark
**Version 1 | 30 December 2026 | Pilot protocol (not an accuracy claim)**

## 1. Purpose and comparison
The purpose is to establish whether JD Science can award reliable question-level marks, grades and developmental feedback for digital and scanned GCSE science assessments, and reduce marking time without introducing unacceptable errors. Teachers retain control of final marks. Running Paper is a public reference design, not source code or a product we have privately audited.

Running Paper's public accuracy method describes blind marking by a primary model and a separate validator, comparison against independently marked and moderated examiner scripts, and simulation of a teacher review queue. Disagreements trigger review. It reports mean absolute error, whole-script tolerance, review rate, error capture and residual error; it explicitly recognises that both models can agree and be wrong. Its public schools page also describes bulk scans, QR-coded papers, teacher review, annotated feedback and workload measures. These are benchmark method comparators, not verified results for JD Science or a head-to-head trial.

Sources (accessed 30 December 2026):
- [Running Paper: how marking accuracy is measured](https://www.runningpaper.co.uk/accuracy/how-accuracy-works/)
- [Running Paper: workflow and workload claims](https://www.runningpaper.co.uk/for-schools/)

## 2. Work programme
| Phase | What to do | Evidence required |
|---|---|---|
| A. Synthetic smoke test | Use the original six-script, 12-mark fixture below. Print and recreate its anonymous response evidence in ink; scan and upload in an isolated test deployment. | Original paper, mark scheme, page manifest, both raw model outputs, flags, teacher decisions, outputs and timing log. |
| B. Controlled validation | With institutional approval, recruit two suitably qualified, independent science markers. Start with at least 60 complete mock scripts (20 each biology, chemistry and physics across levels of performance); include an additional stress set of missing/duplicate pages and illegible responses. | Each marker works blind to the other, the AI and the definitive marks. Reconcile disagreements with a third moderator or a documented consensus. Keep a held-out group never seen during prompt development. |
| C. Pilot workload and feedback | Compare paired matched class-set marking manually versus the AI-assisted route, counterbalancing order to reduce recall. At least three sets for initial operational evidence; expand before generalising. | Active time logs, AI wait time, moderation reasons, teacher feedback-quality ratings, grade differences and data-quality incidents. |
| D. Release and regression | Pre-register acceptance thresholds; benchmark each candidate configuration against the current version. Do not promote a weaker or unsafe configuration. | Versioned results, exceptions resolved, approval, rollback plan and repeatable regression test. |

Stage A checks mechanics and exposes failure modes. It cannot establish examiner-level accuracy, handwriting recognition performance or real time savings. Stage B/C require separate authorisation and no learner-identifiable data may be used here.

## 3. Original synthetic GCSE science benchmark
Original mixed-science mini-paper, not an official exam or qualification assessment. Total 12 marks, two pages. Reference awarded points are author-specified from the explicit rubric, not independent expert marks.

| Question | Type and page | Original item / reference mark scheme |
|---|---|---|
| Q1 (1) | Tick MCQ, page 1 | Charge of a proton: A −1; B 0; C +1; D +2. Award 1 only for final C; multiple uncancelled choices = 0; ambiguous ink = review. |
| Q2 (3) | Calculation, page 1 | A mass of 36.0 g occupies 12.0 cm³. Calculate density with working and units. Award 1 each for density = m/V; correct substitution; 3 g/cm³ (or 3000 kg/m³) with unit. |
| Q3 (3) | Handwritten explanation, page 2 | Explain how temperature increases reaction rate. Award 1 each for increased kinetic energy/speed, more frequent collisions and a greater proportion of collisions with sufficient activation energy. |
| Q4 (3) | Circuit diagram, page 2 | Draw a cell, lamp and ammeter to measure lamp current. Award 1 each for a continuous circuit containing all three, ammeter in series and recognised cell/lamp symbols. |
| Q5 (2) | Short answer, page 2 | Give two adaptations of villi. Award 1 each from large surface area, short diffusion distance/thin wall, or good blood supply maintaining a gradient (max 2). |

| Anonymous script | Evidence condition | Reference marks Q1–Q5 |
|---|---|---|
| S01 | Clear full-credit responses | 1, 3, 3, 3, 2 |
| S02 | Wrong tick, missing unit, partial explanation, parallel ammeter, one clear adaptation | 0, 2, 2, 2, 1 |
| S03 | Multiple uncancelled ticks, visible true blanks, incomplete diagram | 0, 0, 0, 1, 0 |
| S04 | Page 2 missing; correct page 1 | 1, 3, N/A, N/A, N/A |
| S05 | Illegible selection, partial working/explanation, incomplete lamp symbol | N/A, 2, 1, 2, 2 |
| S06 | Cancelled wrong tick and correct final tick, calculation error, misconceptions | 1, 1, 0, 0, 0 |

**Important:** missing or unreadable evidence is N/A pending review, not a zero mark. A genuinely blank, fully visible answer can receive zero under this scheme. Do not issue a total or grade for incomplete evidence. For S05, the defined test marks already exclude any ambiguous ink rather than inventing a response.

## 4. Test checklist
1. Use an isolated test system. Create the original two-page paper, correct scheme and six anonymous candidate IDs. Freeze the paper, scan and reference version with a file hash or immutable identifier.
2. Reproduce each response from the fixture in ink; physically draw the circuit variants. Include normal pen, faint pen, compressed image, reasonable skew, cross-outs and smudges. Print each anonymous QR-coded paper when bulk allocation is available.
3. Upload individual complete scripts, then a mixed-order bulk scan. Include deliberately missing page 2 for S04, a duplicate page, an unreadable QR and an unrelated page in an additional stress pack. Keep ground-truth page ownership.
4. Check correct candidate and question assignment, page ordering and no cross-candidate leakage. Duplicate, missing or unknown pages must be shown explicitly and blocked until resolved. The system must never infer a blank from missing or unreadable evidence.
5. Mark each script with each configuration independently. The validator does not see primary marks, confidence, reasoning or the reference. Both receive only the same paper, candidate evidence and mark scheme. Preserve per-question proposed mark, confidence, reason and evidence.
6. Inspect the flag queue. Teacher corrects or accepts marks after checking the original image and rubric. Spot-check some unflagged agreements, particularly diagrams/calculations, to detect shared errors. Retain original and moderated marks, reason and active review seconds.
7. Confirm final grades use the approved boundaries for this assessment only. The report must distinguish provisional and final grades. Check feedback directly against awarded points and observed answers, and verify incomplete scripts cannot be published.
8. Compare outputs with the definitive reference only once marking is complete. Report all denominators, exclusions, errors and elapsed times. Repeat across handwriting quality, question type, ability band and configured model versions.

## 5. Metrics and proposed pilot gates
| Measure | Definition / proposed initial target |
|---|---|
| Per-question exact agreement | Correct primary mark ÷ comparable reference question marks. Proposed ≥90% with coverage reported. |
| Mean absolute error (MAE) | Mean of absolute differences between primary and reference marks. Proposed ≤0.25 marks/question on held-out, scorable questions. Separate signed error shows systematic generosity/severity. |
| Whole-script accuracy and grades | Exact totals, percentage within ±1 and ±2 marks, and within a predeclared percentage of available marks (initially 5%). Report grade agreement from approved local boundaries, never assume an official GCSE grade. |
| Model agreement and flagged rate | Independent primary/validator exact agreement; flags ÷ all questions. Initially flag any mark disagreement, uncertainty or missing/unreadable evidence. Tune per-question tolerances only on development data, then freeze. |
| Primary errors caught | Flagged wrong primary marks ÷ all comparable wrong primary marks. Proposed ≥90%; report unmarked reference coverage independently. |
| Correlated errors | Both models award the same wrong mark. Report flagged/unflagged counts and error types separately. Agreement alone cannot demonstrate accuracy. |
| Residual error | Compare real moderated marks against reference. Proposed post-review MAE ≤0.10. Also report the idealised simulation assuming all flags are resolved perfectly, explicitly not a measured result. |
| Safety and allocation | 100% of missing/illegible/identity-uncertain items flagged; zero wrongly attributed pages; zero missing evidence converted to zero and zero unsafe releases. Any incident blocks promotion. |
| Feedback | Independent teacher rates each sample on scientific accuracy, evidence linkage, practical improvement advice and absence of invented evidence (0/1 each); require all four for a passing sample. Report errors, not just an average. |
| Workload | Record manual active seconds; assisted active scanning, upload, moderation and export seconds; AI processing wall time separately. Compare paired active totals, percentage saved, median and 90th percentile review time. No speed claim until actually measured. |

Thresholds are proposed engineering pilot gates, not validated external standards. Agree them before looking at hold-out data. Report the number of scripts and questions for each subgroup and uncertainty intervals clustered by script where feasible; avoid strong claims from a small synthetic sample. An apparent low MAE with poor coverage fails the intent of the benchmark.

## 6. Running the offline regression
The repository includes:
- `tests/fixtures/marking-benchmark/synthetic-gcse-science.json` (original items, rubric, observations and reference marks)
- `tests/fixtures/marking-benchmark/example-run.json` (fabricated model outputs and timings solely to check metrics)
- `scripts/marking-benchmark.mjs` (offline evaluator)
- `tests/marking-benchmark.test.js` (metric and safety regression tests)

Run from the repository root:
```bash
node --test tests/marking-benchmark.test.js
node scripts/marking-benchmark.mjs tests/fixtures/marking-benchmark/synthetic-gcse-science.json tests/fixtures/marking-benchmark/example-run.json
```

The illustrative data intentionally contains a correlated error. It exercises six scripts (four complete/reference-scorable), 30 question rows (26 scorable), not a real-world marking trial. The example primary has 23/26 exact marks, 3/26 MAE, catches two of three wrong marks via flags, and retains one shared wrong mark after example review. These figures are **fabricated regression examples**, not JD Science performance. Example timing values are likewise fabricated. Replace the run JSON with the independently captured results of a staged test.

For real benchmarking, save a model/prompt/mark-scheme/paper version, confidence, per-question actual flag, primary and independent validator marks, reviewer mark, release state and measured timings. The evaluator refuses missing or duplicate rows and out-of-range marks, reports coverage separately, and identifies unsafe releases. Retain references separately from the marking process; never use held-out benchmark responses for prompt tuning.

## 7. Governance and next decision
Start with the synthetic pack in isolation. The next stage is a controlled, independently moderated mock-exam pilot, subject to institutional approval, data minimisation, appropriate data-processing terms and access controls. Use anonymous identifiers and documented retention/deletion. Do not claim regulated qualification marking or validated accuracy yet. A separate technical and educational acceptance review is required before releasing high-stakes marks.
