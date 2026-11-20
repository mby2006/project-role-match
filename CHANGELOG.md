# Changelog

All notable changes to this project are documented in this file.

## [0.5.0] - 2026-11-20

### Added

- `schemaVersion: "2"` evidence-backed interview pack: 30-second decision card, requirement-by-requirement match table (with evidence drill-down), resume bullets, 1/3/5-minute scripts and follow-up trees. Set `schemaVersion: "2"` in the input JSON to opt in; it is the recommended default for new reports.
- Generic role baseline when only a job title is given (`jd.source: "role-baseline"`), explicitly labelled as AI-generated and not the user's JD, with a prompt to supply the real JD.
- Structural no-fabrication guards for v2: quantified results must reference a `candidate.metrics[]` id; `source`-layer deliverables cannot carry first-person claims; match status is derived from `jd.items[].level` via a fixed mapping and cannot be hand-set.
- v2 field-level validation before the quality gates (non-zero exit, no files, nothing in `quality`/receipt/stdout). `schemaVersion` never enters the receipt or stdout.
- Fourth golden fixture (`booking-interviewpack`) and CLI tests for v2 dual-mode behaviour.

### Changed

- `SKILL.md` repositioned from a source-match report to an interview-ready evidence pack, with explicit trigger/non-trigger conditions and Node 20+ caveat.
- Documentation (README, CLAUDE.md, llms.txt, report-input.md, evidence-contract.md) updated for the two schema versions.

### Compatibility

- `schemaVersion: "1"` (the default when the field is absent) is fully frozen: legacy rendering, quality gates and all nine existing golden baselines are byte-for-byte unchanged.

## [0.4.0] - 2026-11-13

### Added

- Source-backed role match reports in Markdown and standalone HTML.
- Citation verification, strict quality gates, gate receipts, and artifact verification.
- Installable Agent Skill packaging with an evidence contract.
- Backend, frontend, and AI examples with golden output tests.
- MIT license.
