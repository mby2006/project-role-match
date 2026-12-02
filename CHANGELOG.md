# Changelog

All notable changes to this project are documented in this file.

## [Unreleased]

### Changed

- v2 evidence now declares a layer (`entry` / `implementation` / `integration` / `runtime`) and the match level is validated against it: `verified` needs implementation plus integration or runtime, `partial` needs implementation, and an entry-only citation can no longer be reported as 已证实. The booking example was corrected accordingly (JD-01 verified with entry + handler + router mounting, JD-02 partial because nothing shows the schema applied) and a `server.mjs` fixture was added for the wiring evidence.
- 「不要主动展开」（`avoid`）与「被问到要如实说明」（`gaps`）正式分开：之前两者被并成「不要讲的点」，同一句话在一处叫你别说、在另一处叫你主动披露。`gaps` 现在只出现在待核实事项（速查卡里单列一节）。岗位基准的标签不再在报告里重复两次，决策卡也不再和 `gaps` 重复。
- `--stage card` no longer renders the full drill-down: the card stays a one-screen preview of conclusion, requirement table and gaps.
- Brief stage picks implementation-layer evidence (up to two citations from different files) instead of the first citation, which used to point at the route-registration line.
- Each requirement's evidence block lists only its own `evidenceRefs`; the rest of the highlight's citations move to 「该亮点的其他证据」 so the reader cannot mistake them for that requirement's support.
- `--stage brief` now carries each highlight's main questions with answers and their "when unknown" fallback, same wording as the full pack, instead of listing follow-up questions only. It also shows a project line (name / role / stack) taken from `project`, omitted when the block is missing.

### Added

- `--format markdown` on `check` prints the rendered report body, so chat-only delivery uses the same bytes the gates approved instead of re-rendering.
- `--include-excerpts` embeds 1–3 validated source lines per citation (Markdown fences, collapsible HTML details). Off by default; when on, the report carries source code and should be reviewed before sharing.
- The five-minute script can be a segmented object (`opening`/`implementation`/`tradeoffs`/`limits`/`verification`) so it can be rehearsed piece by piece; the plain string stays supported and `trigger` may sit in any segment.
- Markdown reports open with a one-line table of contents and put the decision card first; requirement drill-down now uses `###` items with `####` sub-blocks instead of skipping a heading level.
- v2 reports append the git HEAD and uncommitted-change count to the `revision` line (skipped outside a git checkout).
- Optional `project` object (`name`/`kind`/`role`/`period`/`stack`/`repo`) and a 「简历项目经历（可直接复制）」 block: clean bullets plus project metadata, with provenance and quotes moved into a collapsed 「核查版」; the HTML report has a one-click copy button.

### Fixed

- Layer labels can no longer be cosmetic: a `source` resume bullet needs at least one source citation, and a `user-confirmed` bullet needs at least one `contribution`/`metrics` reference. Both used to pass with zero evidence while still printing 源码可证 / 用户确认.
- Quantified claims are checked wherever they appear, not just in `result`: numbers in a bullet's `text` or in any script require `metricsRefs` / a metric reference for that duration, so `30%` or `QPS 1200` can no longer ride along uncited.
- The first-person guard now covers 参与、优化、完成、维护、协助、重构、改造、部署、迁移、接入 and similar verbs, not just 设计/做/实现/写/负责/开发/主导/搭建.
- `apply` additionally requires at least one headline highlight to be backed by a verified or partial must-have requirement, so a minor must item can no longer carry a highlight that only satisfies a bonus item.
- v2 reports now render `matches[].interview` and `matches[].questions[].answer` under the requirement drill-down instead of validating them and then dropping them. Previously the input was required, the quality gate counted the three questions, yet neither Markdown nor HTML showed them.
- Drill-down is expanded once per match: later requirements that cite the same evidence say "详见 JD-01" instead of repeating the whole analysis. Matches not cited by any requirement get a fallback section so their interview notes cannot disappear.
- `questions[].whenUnknown` is accepted and rendered as "不会时怎么答", matching the follow-up tree; answers carry a note that general principles are not project evidence.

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
