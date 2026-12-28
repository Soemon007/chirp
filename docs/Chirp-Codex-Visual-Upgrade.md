# Codex implementation brief — Chirp visual storytelling and Sarvam model upgrade

## 1. Role and objective

Act as a senior AI engineer, Electron/TypeScript engineer, systems architect and video director. Work in the existing Chirp repository (https://github.com/Soemon007/chirp). We are participating in the Sarvam end-year hackathon.

Chirp is a desktop companion for developers. It observes Git checkpoints and asks contextual questions, remembers the project's approaches, experiments, metrics, successes, failures and developer reflections, and creates authentic, evidence-grounded posts from that temporal journey.

We have implemented the core text system. Now extend it so a developer can work normally, collect relevant screenshots and short recordings, select an existing post/story, and generate a polished narrated build video using the same verified memory.

**Read `Chirp-Visual-Storytelling.md` in full before planning.** It describes the agreed director's treatment, target scenes, capture policy, proposed storage, event linking, VideoPlan, timing and tests. This brief adds the implementation order, Sarvam model choices and acceptance criteria. If the document is not within the repo, locate the supplied copy or ask for it; this brief still supplies the essential implementation context.

The primary outcome is a real, playable video exported by Chirp from its own project memory and approved visual assets. A judge should be able to experience the feature without spending hours building a project.

## 2. Execution instructions

First inspect the current repository, its AGENTS.md instructions, README, package scripts, build system, tests and the actual source code. Verify the Git branch and identify existing local edits; preserve them.

The prior review found the Electron app, TypeScript, SQLite memory, Git worker, dynamic aspect index, development events, temporal relationships, PostService, grounded post verification, screenshot capture, screen replay, diary media and a reel workflow. Inspect what exists today. Do not assume the earlier review is still accurate.

Likely starting points (adapt to actual structure):
- `src/main/main.ts`, `controller.ts`, `picture.ts`, `reel.ts`, `src/studio`, the renderer, preload and IPC contracts.
- `src/memory/schema.ts`, `store.ts`, `worker.ts` and project/diary integration.
- `src/posts/service.ts`, `retrieve.ts`, `types.ts`, `demo.ts`.
- `src/core/sarvam.ts` and the real/mock brain, settings and speech integrations.
- Existing tests, packaging and demo/smoke scripts.

Before major implementation, produce a practical `VISUAL_IMPLEMENTATION_PLAN.md` or update the existing project planning document. Include: current-state audit, reused modules, changes by file, migration plan, model contracts, milestone steps, tests and risks. Record actual decisions and trade-offs. Be specific about which existing functionality stays untouched. Use the phases below to implement incrementally, running relevant tests after each working slice. Report what changed, what was verified and what remains. Do not stop after writing a plan when implementation can proceed.

Keep the existing text system and legacy quick draft/replay functional, including when media capture is disabled or a voice/vision API fails. Do not introduce a graph database, separate backend service or new UI framework unless a concrete dependency requires it. Avoid an unrelated UI redesign; add the controls and views needed for the visual workflow. Preserve the user's APIs, database and data.

## 3. Product experience and video treatment

Two entry points:
1. During normal development, with capture explicitly enabled for a project, Chirp observes the approved region, saves meaningful moments and links them to eventual memory events.
2. In the existing post composer, select a verified post and choose **Make video**. Configure duration/language/voice, review the proposed storyboard, replace or remove a shot, preview and export a local MP4.

Full Project preset, roughly 40–55 s (default 45):
- 0–3 s: memorable opening clip or still and a consistent animated title; keep title-only time very short.
- 3–8 s: explain the idea and motivation with a short screenshot montage. Optionally use a simple, licensed shutter sound or remain silent.
- 8–13 s: initial plan and work footage (candid camera and/or approved coding window).
- 13–18 s: simplified system diagram if it helps explain the story.
- 18–27 s: one important approach and its outcome.
- 27–34 s: the change, reason, result or learning.
- 34–41 s: uninterrupted real payoff or verified current state.
- 41–45 s: personal reflection or next step.

Build Update preset (15–25 s): opening → prior state → meaningful change → real result/current state → next step.

For other existing post categories (Technical Deep Dive, Failure to Breakthrough, Experiment and Results, Learning and Experience, Feature Launch), keep the VideoPlan generic and add category templates after the two core presets work. The original document has the intended durations and story structures.

Style: 1080x1920 portrait, 30 fps; 720x1280 preview where practical. Use consistent typography, charcoal/warm white/amber project template, mobile-readable text, hard cuts, limited still-image motion, selective transitions and at most two caption lines. Crop only inside permitted source bounds. Use the template creatively but do not require every scene if there is insufficient evidence. If a visual cannot be obtained, prefer a shorter coherent story, an explicitly later recorded demo, an approved evidence card, or a missing-shot request. Never fabricate proof or reactions.

## 4. Sarvam-first model architecture

Use Sarvam-hosted APIs for cloud AI. Local libraries for deterministic image processing, video compositing and storage are expected. Do not introduce Gemini, OpenAI, ElevenLabs, Whisper-as-a-cloud-service or a separate cloud vision provider. Token Factory hosts models made by other developers; distinguish these from Sarvam-native models in the submission.

Extend the current Sarvam client through narrow, typed adapters. Check official current documentation, actual account capabilities, supported model IDs/parameters and endpoint contracts before coding live requests. Reuse existing authentication, redaction, structured output, retry, cancellation and error handling. Configure adapters with test fixtures/mock responses. Do not hardcode keys or expose them via renderer IPC. Use bounded calls, caching keyed on model/input/schema version, safe logging and per-project cancellation. Verify supported structured-output options; validate responses locally even if the API enforces a schema. A missing API or unavailable beta capability must degrade gracefully.

| Product | Model or API | Application | Priority |
|---|---|---|---|
| Sarvam 105B | existing text client | Existing analysis and PostPlan remain; new Video Director, narration script, architecture diagram spec and evidence review | Core |
| Sarvam Prism | Decisions API | Existing text triggers; rank importance of potential moments using sanitized metadata and event context | Core, extend |
| Token Factory | `glm5.3-flash` as first image-capable candidate; `gemma4` as optional Sarvam-hosted alternate | Approved screenshots and selected keyframes → structured visual descriptions, visible changes, candidate focus region | Core |
| Token Factory | `clef` via Decisions API | Typed visual questions for relevance, legibility, scene role, hook/payoff potential. Model returns probabilities; no free-form caption. | Core, after local filtering |
| Saaras | existing ASR; probe `saaras:v4` word timestamps | Voice input; transcribe generated or recorded narration into timestamped captions and verify spoken content | Core, extend |
| Bulbul | currently supported voice model | Existing companion voice; stock voice narration fallback | Core, extend |
| Content Studio / Instant Voice Cloning | `POST /voices/create`, `POST /voices/clone` (verify current contracts) | Explicitly enrolled personal voice, optional reuse of user-approved solo sample | High |
| Dictate | clip endpoint `POST /v2/dictate` or appropriate documented route | Context-aware developer answer cleanup using known project terms, retain raw transcript | High, independent |
| Mayura / Sarvam Translate | supported translation API | Translate verified narration/post and captions without changing factual story; adjust timing for each language | High, independent |
| Document AI | document extraction API | Test extraction of selected approved experiment tables and metric/result screenshots; optional improvement only if justified vs local OCR | Optional |
| Content Studio Dubbing | documented dubbing job API | Optional multilingual version of completed video, with separate approval to upload whole media | Later |

Do not integrate Cowork or the managed Voice Agents platform simply to increase product count. The existing interaction architecture is appropriate.

Model-specific boundaries:
- 105B and Prism consume text; do not send images to either. Clef accepts image input for typed decisions. The multimodal Token Factory chat model provides descriptive image understanding.
- Use local content-difference and quality checks before remote model calls. A model can classify or interpret approved footage, but cannot establish causal project facts or guarantee the absence of secrets.
- For selected screenshots and clips, apply privacy checks; only submit explicitly authorized, sanitized keyframes/crops. Keep raw webcam footage local by default, and allow separate opt-in before any approved camera keyframe is uploaded. No full video upload needed for the primary director.
- Preserve raw ASR transcript as original evidence. Dictate cleaned text is a separate derived representation, show it to the developer for correction/confirmation, and never replace original evidence silently. Include only bounded, non-sensitive vocabulary/context derived from aspects and relevant technical terms.
- Saaras word-level timestamps (if supported) come from the actual generated audio, not estimated text timings. Align transcript to the approved script; use clause-level timing or measured beat durations if alignment fails.
- Voice cloning is beta: implement enrollment/preview, explicit consent for cloud processing, voice creation, generation, deletion/revocation handling and fallback to stock voice or a manual recording. Never clone from routine conversations without separate explicit consent. Explain workspace visibility and account access before enrollment. Use one approved voice consistently.
- Support the existing English/Hinglish workflow. Make an additional supported input language configurable; suggest Marathi as a candidate, not a hardcoded preference. Test code-mixed technical vocabulary, script choice and caption font fallback. Translate only approved content; validate names/metrics/units, preserve code identifiers. Don't block visual export on the extra language or optional products.

Official reference starting points:
- https://docs.sarvam.ai/api/token-factory
- https://docs.sarvam.ai/api/token-factory/models/glm-5-3-flash
- https://docs.sarvam.ai/api/token-factory/models/clef
- https://docs.sarvam.ai/api/token-factory/decisions-api
- https://docs.sarvam.ai/api/api-guides-tutorials/dictate/overview
- https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/how-to/word-level-timestamps
- https://docs.sarvam.ai/api/api-guides-tutorials/voice-cloning/overview
- https://docs.sarvam.ai/creative-cloning-use
- https://docs.sarvam.ai/api/getting-started/models

## 5. Capture and trigger system

Separate time-critical local capture from asynchronous semantic analysis. A meaningful event often occurs before a Git commit, and AI analysis may finish later. Do not wait on an LLM to pin a recording.

Reuse existing screen replay, screenshot and recorder paths where possible. Implement a capture policy with an explicitly chosen application window/region, visible state indicator, project scope, pause/resume, stop, manual pin and recording review. Camera is a separate session-only opt-in, off by default. Do not silently switch to a whole-monitor capture or collect mic/system audio in replay. Crop and mask before buffering, preserve source identity and geometry, pause on window loss, lock, project switch, source/geometry change or permission revocation. Do not span source or project boundaries. Reject unrelated private content, unapproved AI chat, credentials and third-party footage. Keep an always-accessible stop/pause action.

Proposed defaults, tune on actual hardware:
- Screen 15 s bounded compressed replay ring, 15 fps, up to 1080p; optional camera 8 s ring, 720p/15 fps. Use valid segments/initialization data and a shared monotonic clock plus UTC metadata.
- Pin previous footage immediately, gather a limited post-roll only if still authorized, and finalize in the background. Extract screenshots from the best stable frame.
- 2 Hz local low-resolution comparison for visual change detection. Ignore cursors, caret, trivial scrolling, loading spinners where possible. Use perceptual deduplication, stable-state checks and clipping bounds.
- Default automatic cooldown 20 s per source/type; 12 automatic stills and 6 automatic clips per hour, manual pin exceptions to cooldown only. Expire unselected candidates after 24 h and cap per-project storage starting at 500 MB. Suspend new retention if capacity cannot be met without removing pinned/approved assets.

Trigger table:
- Manual save moment: screen −12 to +3 s, optional camera −4 to +3 s, representative still.
- First stable preview: still after approximately 800 ms stability.
- Significant UI change: screen −5 to +2 s and settled still.
- Explicit task runner failure/success/experiment: screen −4 to +3 s, specific result region; optional camera −2 to +4 s. Use real run ID, target, command label and outcome when available. Implement runner integration after basic capture works.
- Sustained active editor work: occasional 4–6 s approved work footage; initial sampling at most every 10 min.
- New local commit/revert: pin recent approved footage if appropriate; do not automatically retain an unrelated window. Catch-up commits after restarts never capture new footage retroactively.
- Developer question/answer: link to known question/event ID and allow developer attachment; footage captured during reflection is not an earlier reaction.
- Missing result when composing: prompt to record a focused 5–8 s demonstration of the current state.

Never infer failures or successes from color alone. Use local runner signals or developer-confirmed evidence; label model observations as provisional. Detecting a change can justify a candidate but not its narrative truth.

## 6. Media memory and temporal graph

Reuse the current SQLite development-event and event_media schema where it meets requirements. Inspect the real schema before migrating. Additive schema/version migrations only. No full database rewrite. Store binaries in per-project app data outside Git; SQLite contains metadata, provenance, associations and render state.

Recommended entities (adapt names, avoid duplicate tables):
- capture_sessions: project, consent flags, source/region version, timestamps and stop reason.
- media_assets: project/session, stable ID, kind, start/end, duration, dimensions, fps, path relative to trusted storage, mime/size/hash, origin, review state, expiry and derivation.
- media_segments: asset ID, useful offsets, representative frame, observed summary, visible change time, focus region, roles, local quality, model scores and versions, privacy flags.
- event_media: many-to-many event ↔ asset/segment. Relation (direct evidence, illustration, work footage, reaction, later demo), association basis, confidence, run/commit IDs and explicit confirmation/rejection.
- video_plans, video_shots, narration_segments, render_jobs: plans, timed edits, audio assets/captions, dependency fingerprint, revision, progress, errors, output and state.

Use foreign keys/project scoping and indexed time/event/review queries. Asset lifecycle: candidate → analyzed or analysis unavailable → approved/rejected → used/expired/deleted. Keep analysis and approval independent. Unlinked assets are legitimate. Write to temp files, verify media, rename atomically, reconcile incomplete DB/files after restart. Use safe paths; no arbitrary renderer file access.

Use a local queue for capture analysis:
1. Preserve approved source region in a candidate, mark review state and local metadata.
2. Deduplicate and run local quality, privacy and stability checks; extract start/change/end keyframes for clips.
3. After authorization/sanitization, Clef evaluates usefulness, relevance, clarity, probable roles and whether recognizable evidence is visible. Use thresholds as configurable heuristics. Skip or batch low-value calls.
4. Token Factory multimodal model generates concise structured descriptors for high-value candidates and visual cue timestamps based on actual keyframe times. Optional local/Document AI OCR of selected metrics. Never infer exact timestamps between sampled frames.
5. Link to the existing temporal events. Prefer explicit user attachment, question/event ID, run ID and commit/capture markers. Otherwise use project, session, aspect, time and context similarity (30 min initial candidate window). Time alone never upgrades association to proof.
6. Revisit links after asynchronous memory analysis. Keep uncertain associations provisional until evidence or user confirmation. A rejected link stays rejected.

Store separately what pixels depict, what verified project evidence establishes, and what the developer says about it. Example: an image shows a pass label; a verified task establishes one specific test succeeded; a personal lesson comes from the diary. Do not collapse these into one unsupported claim.

Corrections, revocations, project deletion, asset deletion or changed post revision invalidate dependent plans, audio and renders. Enforce project isolation at query, analysis, IPC and render boundaries. Provide repair/cleanup logic respecting pins and original files.

## 7. Video Director and structured VideoPlan

Create an isolated video workflow around the current PostService. Read the selected verified post revision and allowed evidence/source IDs via a narrow interface. Retrieve scoped aspect events, bounded relation traversal, developer reflections and media segments. Respect post category and actual coverage period. In full-project mode use representative milestones; do not invent missing history.

Algorithm:
1. Determine the story thesis, tension, most important decision, actual payoff and optional lesson. Reserve credible payoff footage before choosing opening shots.
2. Identify narrative beats for the category. For each beat retrieve a small candidate list from the relevant events. Exclude unsafe/unapproved, unrelated, rejected, wrong-project or unavailable material before ranking.
3. Rank locally with starting weights: relevance 35%, evidence strength 25%, mobile legibility 15%, visible activity 15%, novelty 10%. Incorporate Clef scores and actual association confidence; use different weighting for atmosphere/work footage. Penalize overlap, duplicate frames and repeated shots.
4. Send bounded evidence, narration constraints and candidate IDs/metadata to Sarvam 105B. Have it select narrative structure, visuals, short overlays, scene purposes, script, reason for each selected shot, missing-coverage requests and omission reasons. It must choose only supplied IDs. The director does not generate filenames, FFmpeg commands or arbitrary executable code.
5. Validate against the source snapshot. All factual narration/overlay claims reference eligible existing evidence; direct-proof shots need adequate links. Check media review state, bounds, chronology, metrics, units and role consistency. Retry once with validation errors, then use a deterministic short evidence-card sequence or report insufficient evidence.
6. If over budget, drop decorative footage → duplicate coding shots → optional diagram → secondary approaches. Preserve one complete arc and the result/next step. Do not stage or fake reactions.

Define versioned, typed output contracts. Suggested shape (illustrative, map to real IDs):
- VideoPlan: id, project_id, post_plan_id, verified_draft_revision, category, story_theme, language, voice_mode, target_ms, style_version, dependency_fingerprint, beats[], omitted_beats[], missing_media_request.
- Beat: id, purpose, claim_ids[], evidence_refs[], narration_script, target_ms, overlays[], shots[], transition, optional, locked.
- Shot: asset_id/segment_id, role, source_in_ms/source_out_ms, crop, layout, playback_rate (constrained), reason, cue {phrase, source_ms}, fallback.
- Timeline: actual narration audio IDs and measured durations, resolved shot start/end in integer frame/time units, transitions, captions, safe layout and render version.

Reuse the existing grounded claim validation logic through an appropriate interface; narration has different length/style constraints than X posts, so don't reuse unrelated hashtag/character checks. Keep final verified script and actual timed edit distinct. Regenerate only affected narration/scene after editing; validate claims again if the user changes factual content.

Diagram: Sarvam 105B produces a small (3–5 nodes) structured spec with source references for nodes/edges based on the selected revision and verified context. Use deterministic layout/templates; avoid inferring runtime flow from imports alone. Label current diagrams as current if historical design unavailable. Make optional; user can omit or correct it.

## 8. Narration, multilingual output, timeline and renderer

Generate script first from verified beats. Preview/edit and approve script. Aim for roughly 85–95 spoken English words in 45 s, but use measured audio timing for every language. Personal voice, Bulbul, user recording and caption-only are valid voice modes.

Generate audio in natural short beats. Cache with script hash, voice reference, language and model configuration. Decode/measure true duration, avoid clipping or unnatural rate changes. Transcribe generated audio with Saaras; request word timestamps where supported, align actual transcript with script, verify technical terms and numerical statements. If mismatched, use controlled regeneration or clause-level captions and disclose any unresolved quality issue. Caption text/timing must match spoken content. Audio durations drive shot timings; use visible cue offsets for relevant transitions. Shorten or extend beats based on actual coverage and audio duration. Translation produces a new narration/timing revision over the same verified story, not new unsupported facts.

Reuse the local reel pipeline or extend it with a bundled/packaged FFmpeg-compatible rendering path. Inspect executable availability and packaging early. Generate title, screenshot montage, crop/pan, simplified diagram, cuts, overlays, caption tracks, audio mix and MP4. Use safe local argument arrays and template-driven layouts. No model-supplied commands. No default music or source audio; quiet optional approved shutter effect only.

Produce a lower-resolution preview from the same validated timeline, then a 1080x1920 export with H.264/AAC where supported by the installed build. Probe final video and audio streams, frame duration and dimensions, verify actual decoding/playback and ensure dependency revision still current. A render cannot be marked successful simply because the process exits. Add cancel/retry/progress/clear error states.

Build minimal integrated UI: visual capture source/settings, media tray/review, post composer Make Video action, storyboard with scene thumbnail/role/evidence, edit/reorder/replace/remove/lock, voice/language selection, preview/export. Require explicit user review and confirmation before sharing any generated media. Do not auto-publish.

## 9. Milestones, implementation priority and definition of done

Deliver working vertical slices in this order. Check live Sarvam capability and rendering feasibility at the beginning (with authorized test inputs). Proceed with mock/fixture tests when no key is available, and make this distinction clear.

1. **Playable reference cut:** one typed VideoPlan, local renderer and 5–8 approved sample assets; 30–45 s complete captioned/voiced story, title, screenshot, shot cuts and verified export. Add honest labeled demo fixtures. Probe Bulbul, cloning and Saaras timing, keep caption fallback. Test packaged renderer early.
2. **Intelligence and memory connection:** extend schema/store, manual asset import and association, local filtering, Clef and GLM adapters and visual metadata; versioned director, validated plans and storyboard tied to actual PostPlan/evidence. Two templates Full Project and Build Update. Media-only mock fixtures must never masquerade as live API output.
3. **Automatic capture:** approved-window replay/manual pin, stable/change still, commit markers; link the footage asynchronously after commit analysis. Add quotas, lifecycle, cancellation, masking and safe review.
4. **Human storytelling:** optional candid webcam, voice enrollment/clone, Bulbul fallback, real work footage, captions synchronized through Saaras. Add simple diagram generation if time permits.
5. **Model and language upgrades:** Dictate with raw transcript preservation, additional input language and script translation, optional Document AI benchmark/extraction and additional category templates. These are independently testable and can be implemented in parallel with compatible slices if the project workflow permits. Do not claim untested products as integrations. Full video dubbing is optional and requires separate upload approval.
6. **Final testing and submission:** maintain automated tests and sample mode, run real end-to-end path on supported hardware when possible, update docs/settings, package and verify latest installer, list actual Sarvam APIs invoked in demo/live mode and known limitations.

Core hackathon cut line: Milestones 1–3 plus actual narrated output (Bulbul or manual fallback), two templates and one complete real event-to-video journey. Prioritize voice cloning and Clef/GLM integration to demonstrate personalized visual intelligence. Finish webcam, additional language and Dictate/Translate as feasible, with individual feature states. Report deferred scope without pretending it is done. Do not sacrifice a complete demo to implement every optional service.

Acceptance tests:
- **Golden path:** Disposable project → same test fails → pin approved footage → change code → same test passes → commit later → developer confirms reason/learning → grounded post → narrated video. Show correct chronology and same test target; no claim of production reliability from one test.
- **Live vs sample:** judge can open labeled sample project without a key, choose Full Project vs Build Update, inspect supporting evidence, replace a shot, preview/export. Separately verify an actual API-backed project where available.
- **Capture boundaries:** camera off/denied, wrong window, lock, crop geometry change, project switch, source loss, pause, restart, delayed commits, duplicate frames, overlapping triggers. No cross-project frames, no fabricated retroactive capture.
- **Privacy:** unknown/unsafe footage blocked before external calls or output; verify sanitization, explicit camera/voice consent, no key exposure, removed media stays removed.
- **AI failure:** unavailable API, malformed structured output, unsupported language, slow/429 model, rejected shot, insufficient evidence; bounded retries and meaningful fallback; existing text generation works.
- **Evidence:** changed/forgotten claim or asset/voice revocation marks affected plan/render stale; unknown IDs, fake numbers, unsupported causality, unrelated images and misleading later demos rejected.
- **Render:** no clipped narration, unreadable captions or severe A/V drift; correct orientation, test decoding and playback, consistent style, cancellation/retry, low disk and crash recovery.
- **Regression:** existing text tests, memory migrations, PostService, legacy replay, controller and package/smoke paths still pass; run installed Windows app where available.

Track useful measurements instead of invented performance numbers: time to preview, render duration, number of remote calls per story, capture CPU/memory/storage, skipped duplicates, missed moments, shot acceptance, unsupported claims. Test comprehension: can a viewer identify the problem, decision and result after watching once on mute? Ask a real builder whether the narration preserves their voice and experience.

Report completion with: implementation summary, files/migrations, Sarvam models genuinely used and how, tests executed/results, live vs mocked paths, unresolved issues, known platform/account limitations, next priorities and instructions to run sample and real flows. Update README and the implementation/decision documents. Do not promise the upgrade is end-to-end complete without verifying the relevant real path.

Begin by auditing the repository and drafting the concrete plan, then implement the smallest playable vertical slice.
