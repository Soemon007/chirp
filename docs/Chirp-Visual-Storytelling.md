# Chirp · Visual storytelling
## Director’s treatment and engineering plan

**Target** — A developer selects a grounded post and clicks **Make video**. Chirp proposes an editable short film about the same story. Each line can be traced to a source. Each shot has a purpose. The developer decides what can leave the machine.

**Baseline** — Design against the previously reviewed Electron/TypeScript app, SQLite development events, diary, PostService and existing screenshot, replay and reel paths. Verify current interfaces and migrations before implementation. The numbers below are starting defaults to test. This document proposes a design, without claiming new features have shipped.

### 1. Start with the ending

Before choosing an opening, complete this sentence using the selected post and evidence.

> By the end the viewer will have seen ___ change, and will understand why the builder chose ___.

For a reflection, replace the first blank with the moment that changed the builder’s mind. If the result is unresolved, show the current state and the next test. A full-project story gets one through-line and at most two decisions. A short update gets one. If the only available material is a static screenshot, offer a short captioned still or ask for one missing recording.

**Example cut · 45 seconds · Full project**  
Illustrative storyboard for Chirp itself. These are shot requests and a sample script, not a claim that the footage exists. Confirm the builder’s motivation and personal takeaways before synthesis.

| Time | Picture and edit | Suggested narration |
|---|---|---|
| 0–3 s | A code change, then a tight crop of the penguin asking a question. The title “Why did we change it?” appears over the action for 1.2 s. | “Git knows what we changed. What about why?” |
| 3–8 s | Two screenshots in sequence, a commit and a diary answer. Use one soft shutter sound on the cut. | “We wanted to keep the part of building that gets lost between commits.” |
| 8–13 s | Candid of the builder working, then a selected editor region. Let the voice continue across the cut. | “So we picked a moment we already had in our workflow.” |
| 13–18 s | Reveal three connected blocks, one at a time. Commit → Question → Diary. Label it “How a decision gets saved”. | “A commit gives Chirp a checkpoint. A question gets us the context.” |
| 18–27 s | Show a real change of approach. Hold on the relevant lines, then the actual question. | “Take a piece of code we removed. Did it fail, or did we just find a simpler way?” |
| 27–34 s | Show the developer’s actual correction in the diary. Highlight one approved phrase. | “We let the developer correct the interpretation before it becomes part of the story.” |
| 34–41 s | Uninterrupted payoff. Show the resulting post, open its evidence, highlight the matching line. | “Here’s the draft. And here’s the answer that backs up this line.” |
| 41–45 s | Brief real candid or return to the opening question, now answered. Leave the last half-second quiet. | “That’s the bit I’d want to remember.” |

**Editorial rules**

- Open on a change, a specific question or an unexpected outcome. If the user wants a standalone title, cap it at about 0.7 s. Never spend the opening on a long logo animation.
- Use the opening as a promise. A quick glimpse of the result can appear first. Reserve the continuous result demo for the end. Avoid replaying identical frames.
- Each approach has a tiny arc — choice → observed outcome → next decision → optional lesson. Keep the portion that changes what the viewer understands. If a second approach adds little, spend its seconds on the payoff.
- The diagram earns its place only when it explains a decision. A speaking person or a working demo can replace it. A candid can show someone working. Only a clip from the actual moment can represent a reaction to it, and the builder should approve that interpretation.
- Use hard cuts for cause and effect, a soft shutter for the introduction, a subtle push-in on stills, and a quiet ending. Keep effects silent by default apart from the approved shutter. No background music needed.
- Proposed template — 1080×1920 portrait at 30 fps, dark charcoal #101418, warm white #FAF8F2, amber #FFB547 accent, one bundled sans-serif family with script-specific fallback. One or two lines of captions, roughly 56 px at 1080 width. Keep critical content away from the outer 8% and bottom 18%. Verify on a phone at normal size. Use a 720×1280 preview. If code is illegible, crop to the few lines being discussed or switch to a landscape preset later.

### 2. Capture only what the story will need

| Story need | Capture source | Evidence standard |
|---|---|---|
| Hook or payoff | Short working interaction, before/after states, meaningful question | Real visible change or a verified question. A reaction is optional. |
| Origin | First approved mockup, early UI, README crop, diary | Motivation comes from the developer. If absent, explain the project’s purpose. |
| Work | Time-compressed editor activity or candid | Atmosphere only. Do not infer hours worked, stress or effort. |
| Design | Generated diagram backed by selected project evidence | Version and sources for each edge. Call it a simplified view. |
| Turning point | Failed run, revert, test, output or developer correction | Match the same feature and relevant run. A revert alone does not establish failure. |
| Result | Demo of the actual workflow, verified output or measured change | Tests support test claims. Product adoption requires separate evidence. |
| Ending | Diary reflection, actual next step or candid | Use the developer’s own meaning. Avoid invented emotions. |

### 3. Separate capture time from understanding time

Git remains the analysis checkpoint. A bug, a first successful demo and the developer’s reaction can all occur before the commit. An asynchronous model call can finish after the relevant footage has disappeared.

    Approved source → crop and mask → short rolling buffer in RAM
                                  ↘ local signal → pin candidate → inspect locally
    Commit → existing memory worker → development event → resolve candidate links
    Approved post + linked assets → VideoPlan → narration → timed edit → preview → export

Use a **local fast path** for preserving a potential moment and a **later analysis path** for deciding whether the moment matters. Neither waits on the other. A capture failure must never block the text pipeline.

#### Consent and regions

1. Per project, offer Off, Screenshots, and Screen replay. Camera is an independent, session-only switch. Show the selected source, live crop preview, active capture indicators, Pause, Save last moment, Discard and Stop. Do not start camera or clone a voice during ordinary onboarding.
2. Select a dedicated application window and optionally draw a rectangle. Do not silently switch to a whole monitor. A browser window can change tabs. Prefer a dedicated demo window. Pause on uncertain identity, project switch, lock, source loss or permission revocation. Invalidate the crop on layout or display changes until verified.
3. Save normalized region coordinates relative to the captured frame, after accounting for scaling and letterboxing. Mask private areas before writing to the replay buffer. Separate the permitted capture region from the later editorial crop, which can only shrink it.
4. Suggested presets — preview canvas without browser chrome, editor code pane without tabs/sidebar, test summary panel without shell prompts or paths. Chat with an AI coding tool requires a deliberately selected region and manual approval. Exclude private prompts and unrelated conversations. Never reconstruct the hidden part of a crop.
5. No desktop or mic audio in replay. Record speech only for explicit voice interactions or narration. Keep camera off by default. Discard the camera buffer on stop. Keep a persistent indicator for as long as a stream is active, including the period before a moment is saved.

#### Proposed triggers

Use one shared monotonic time base per session and UTC timestamps for persistent links. Negative offsets mean seconds before the signal. Each row applies only to enabled sources. A screenshot-only session has no replay history.

| Trigger | Capture plan | What qualifies it for retention |
|---|---|---|
| Save last moment button or hotkey | Screen −12 to +3 s, optional camera −4 to +3 s. Save one sharp still. | User pin. Bypass cooldown, never consent or privacy gates. |
| First stable view of a project preview | Take a still after about 800 ms of visual stability. | First approved baseline for that view, deduplicated. |
| Meaningful change in a preview | Compare masked low-resolution frames at 2 Hz. After movement settles, pin −5 to +2 s and the settled still. | Distinct end state relative to the prior stable view. Ignore cursor motion, caret, scroll-only changes and loading spinners where detectable. |
| Failed or successful run | With an explicit task signal, pin −4 to +3 s and a tight result still. Optional camera −2 to +4 s. | First new failure signature, or fail → pass for the same command and target. Repeated failures merge. |
| Sustained editor work | After roughly 60 s of activity in an approved editor, keep a 4–6 s sample from a visibly active interval. | At most one per 10 min while work footage is missing. Avoid retaining keystrokes or collecting full text. |
| New local commit or revert | Immediately pin the recent approved interval if present. Associate hash, working session and time. | Keep only a useful, distinct visual. No terminal screenshot just because Git changed. A catch-up commit never triggers a fresh recording. |
| Developer answers a question | Carry the existing question and event IDs. Let the developer attach the recent visual or mark it unrelated. | Strong link for the answer. A camera clip taken while answering is a reflection, never a retroactive reaction. |
| Missing payoff at composition | Offer “Record the result” for a user-driven 5–8 s demo. | Attach to the selected story as a later demonstration. Preserve its real timestamp. |

A test runner wrapper or IDE task integration can emit a run ID, target, normalized command label and exit status locally. Where unavailable, use the hotkey, existing project signals and a user-confirmed outcome. Do not infer that tests passed from a green screen. For V1, select one primary window at a time. Retain earlier approved material when explicitly switching windows, while clearing the transient buffer.

#### Buffer and retention policy

- Reuse the replay path after inspecting how it emits segments. Start with a 15 s screen ring, 15 fps, up to 1080p for legible crops, and an optional 8 s camera ring at 720p/15 fps. Use compressed segments, a keyframe-aware reader and a common clock. Preserve the initialization data needed for decoding. Test cuts at every segment boundary.
- At 3 Mbps screen and 1 Mbps camera the compressed payload is about 6.6 MB for these rings combined, before encoding surfaces, runtime overhead and pinned material. Measure actual CPU, memory, GPU and battery load. Reduce capture rate or disable automatic B-roll first under pressure.
- Pin at signal time, gather available post-roll, then finalize asynchronously. On pause, discard unapproved in-flight footage. Never extend across source changes. Extract stills from the same permitted stream. Prefer the sharpest stable frame near the relevant transition.
- Coalesce overlapping windows while keeping distinct trigger markers. Start with a 20 s automatic cooldown per source and event type, bypassed by a new result or manual pin. Initial budget per hour is 12 automatic stills and 6 automatic clips, plus manual pins. Expire unselected temporary candidates after 24 h. Use a configurable 500 MB per-project cap. Ask before deleting pinned or approved material. At capacity suspend automatic retention.

### 4. Media memory and evidence

Store the media files under the app’s per-project data directory, outside Git. SQLite stores IDs, descriptions, provenance, state and relationships. The memory system already has development events and event_media. Inspect its actual keys first. Add an association table only if it cannot represent multiple media per event and multiple events per asset. Keep the text pipeline usable if the media directory is missing.

| Proposed record | Important fields |
|---|---|
| capture_sessions | id, project_id, start_utc, end_utc, approved_source_alias, region_version, consent_flags, stop_reason |
| media_assets | id, project_id, session_id, kind, origin, start_utc, end_utc, monotonic_offset_ms, duration_ms, relative_path, mime, width, height, fps, bytes, checksum, parent_asset_id, review_state, expires_at |
| media_segments | id, asset_id, in_ms, out_ms, best_frame_ms, focus_rect, visible_summary, role_candidates, quality_json, privacy_flags, analysis_version |
| event_media or extended join | project_id, event_id, asset_id, segment_id, relation, trigger, confidence, link_basis, confirmed_by_user, run_id, commit_hash |
| video_plans | id, project_id, post_plan_id, draft_revision, scope, target_ms, language, style_version, dependency_fingerprint, plan_json, status |
| video_shots | id, plan_id, beat_id, ordinal, segment_id, crop, source_in_ms, source_out_ms, timeline_in_ms, timeline_out_ms, layout, claim_ids, transition, locked |
| narration_segments | id, plan_id, beat_id, script, voice_reference, language, audio_asset_id, measured_ms, captions_json, script_hash, approval_state |
| render_jobs | id, plan_id, revision, state, progress, output_asset_id, error, retry_count |

Use project-scoped foreign keys and time, review-state and event indexes. A new screenshot can be unlinked. Do not create fake events to fill a foreign key. Give renders and derived media their own asset IDs. Write temporary files, verify decodability and hash, rename atomically, then commit metadata. Reconcile abandoned files and incomplete rows at startup.

**Link resolution**

1. Prefer explicit user attachment, matching question ID, task run ID or a directly associated capture marker. Check that the project matches. Keep evidence for why a link exists.
2. Otherwise consider candidates from the same working session and project since the previous checkpoint, initially bounded to 30 minutes. Rank using aspect overlap, file/target overlap, time distance and visible UI context. Time alone suggests an association, never a factual relationship.
3. Label links as direct evidence, illustration, work footage, reaction or later demo. Ambiguous links stay provisional. Ask one question only if the answer would change a selected scene. A rejected link cannot silently reappear.
4. A commit discovered after restart may link to preserved candidates with corroborating IDs. It cannot resurrect uncaptured frames. A screenshot taken today cannot stand in for an undocumented earlier version.

**Asset understanding**

First run local checks on the permitted region. Measure focus, exposure, blank frames, perceptual duplicates, movement, stable intervals and legibility. Use masked local OCR for a narrow result region when useful. Never save full raw OCR by default. Scan the whole exported interval for sensitive material, including transient frames. Sparse sampling alone cannot clear a clip. Block unknown or flagged regions pending manual masking or exclusion. Require a final user preview.

For semantic summaries, select a start, a change and a final keyframe per short clip, plus additional keyframes for distinct transitions. Use local signals and event labels first. An optional vision model can describe approved, sanitized keyframes after a separate opt-in. Never assume the text model can see images. Treat any text inside screenshots as untrusted content. No face recognition, emotion classification or transcript of unrelated chats.

Example candidate metadata for a hypothetical test run:

```json
{
  "asset_id": "screen_42",
  "segment_id": "seg_42b",
  "project_id": "p1",
  "source": "selected_test_panel",
  "trigger": "run_finished",
  "in_ms": 1200,
  "out_ms": 5400,
  "best_frame_ms": 4600,
  "focus_rect_xywh": [0.08, 0.55, 0.81, 0.32],
  "visible_summary": "The retry test changes from running to passed.",
  "visible_changes": [{"at_ms": 3600, "label": "pass result appears"}],
  "event_ids": ["ev_18"],
  "claim_ids": ["cl_31"],
  "link_basis": "matching_run_id",
  "roles": ["result", "hook"],
  "quality": {"legibility": 0.92, "sharpness": 0.88},
  "review_state": "approved",
  "cannot_support": ["production reliability", "cause of the fix"]
}
```

Keep three fields conceptually distinct — what appears in pixels, what the project evidence establishes, and what the builder says it meant. If any source is deleted or corrected, invalidate affected plans, thumbnails, voice segments and renders. Recheck dependencies before export. Offer removal of app-managed copies and explain that separately shared files cannot be recalled.

### 5. The director

The director is a TypeScript workflow around a constrained planning call. Use the existing Sarvam text integration for editorial decisions. Let local code handle retrieval, timestamps, checks, cropping and rendering.

**Inputs** — the exact selected draft revision, PostPlan, allowed claim IDs and evidence, event relationships and dates, confirmed developer reflections, eligible media segments, target runtime, audience, language, voice choice and locked user edits. The draft may use fewer facts than the plan. Reuse the actual verified source IDs and revalidate additional context before expanding the story. No full repository or video upload is needed for directing.

| Post category | Default edit | Essential visual |
|---|---|---|
| Full project | 40–55 s · origin, key decision, outcome, reflection | Earliest credible state and current result |
| Build update | 15–25 s · previous state, change, next step | Before/after or a focused demo |
| Technical deep dive | 30–45 s · constraint, design, trade-off, proof | Simplified diagram plus real output |
| Failure to breakthrough | 25–40 s · failure, diagnosis, change, retest | Same target before and after |
| Experiment and results | 20–35 s · question, method, measured difference | Matched metric, unit and conditions |
| Learning and experience | 15–30 s · moment, reflection, changed practice | Approved builder words and a relevant scene |
| Feature launch | 15–30 s · problem, interaction, value | Uninterrupted working feature |

**Selection algorithm**

1. Choose up to three possible stories from the existing scoped events. For each, identify the central question, tension, strongest verified answer, one useful lesson if available and what can actually be shown. Reserve a credible payoff first. Rank by supported story, visual coverage and human specificity. Prefer a shorter complete arc over an unsupported dramatic arc.
2. Build a small shot list for each beat. Exclude rejected, expired, unavailable, wrong-project or unsafe assets before ranking. Require a direct supporting link for shots framed as proof. Allow approved, unrelated-to-the-claim work footage only as atmosphere in the same project context.
3. Score the remaining candidates on a 0–1 scale. Start with 35% relevance, 25% evidence strength, 15% mobile legibility, 15% visible action and 10% freshness. For work footage, move the evidence weight to continuity and framing. Penalize repeated intervals, near-duplicate images and distracting cuts. Use the best three candidates per beat. These weights are hypotheses for testing.
4. Have the LLM choose from those IDs and supply a concise reason for each chosen shot, the supported narration, a short overlay and any missing evidence. Never give it arbitrary paths, renderer commands or responsibility for precise frame timing.
5. Validate with local rules. Reserve locked scenes. Follow the event sequence after the opening teaser, keep the same subject through a before/after comparison, avoid reusing frames and avoid implying causality just from timestamps. Validate voice and overlays through the existing evidence checks adapted for narration. Do not apply X hashtags or character limits to speech.
6. If the plan fails, retry once with specific violations. Otherwise fall back to a deterministic sequence of approved stills and captions. When over time, drop decoration first, then redundant editor footage, then optional diagram or second approach. Preserve the question, decision and result. Shorten the film when coverage is sparse.

**Diagram workflow** — Request three to five nodes and only the connections needed for this decision. Derive them from the selected revision’s entry points, imports, configuration and known event evidence. Require a source reference for each edge. An import proves a dependency, not runtime flow. If flow is uncertain, show labeled components without arrows or omit the scene. Produce a deterministic layout with native shapes and text, reveal one component at a time, and allow edits. Use the selected historical revision or label the view “Current design”.

**Director output contract** — a beat is a narrative purpose, a shot is an interval on screen. One spoken sentence can span multiple shots. The following is one illustrative beat before timing is finalized.

```json
{
  "beat_id": "b6",
  "purpose": "payoff",
  "target_ms": 5500,
  "claim_ids": ["cl_31"],
  "spoken": "This time, the retry test passed.",
  "shots": [
    {
      "segment_id": "seg_42b",
      "reason": "Shows the same retry test finishing.",
      "layout": "crop_to_focus",
      "sync": {"phrase": "passed", "source_ms": 3600},
      "fallback": "hold_approved_result_still"
    }
  ],
  "overlay": "Retry test",
  "transition": "cut"
}
```

In production, include the selected plan and revision IDs, language, duration budget, style, ordered beats, omitted beats and reasons, missing shot request and dependency fingerprint. Every factual beat needs an allowed source. Every media reference must resolve to an approved interval. Keep initial shot selection separate from the measured render timeline.

### 6. Narration, timing and rendering

**Write to the picture, then fit the edit to the recorded voice.**

1. Draft a short spoken thought for each beat. At 135 words/minute, 40 voiced seconds allow about 90 English words. Reserve breathing room and transitions. Use that budget only for the first pass. Measure real Hinglish and other language output separately. Give the developer a script preview, a pronunciation override for product names, and a choice of “I” or “we” consistent with their role.
2. Use the voice to explain motivation and trade-offs while the screen shows actions and results. Use exact quotations only with an approved source. Validate numbers, units, claimed improvements and personal interpretations against evidence. A screen that shows one green test does not support “we fixed every bug”.
3. Offer captions only, record my own narration, Sarvam stock voice, or an explicitly enrolled personal voice. Keep one voice across the edit. Never repurpose everyday diary recordings automatically. Let the developer deliberately select and preview a suitable solo recording or record a fresh sample. Explain cloud processing, workspace visibility, retention and removal before enrollment. Keep the API key outside the renderer and never log audio or tokens.
4. Sarvam documents a beta saved-voice route using POST /voices/create with a clean 10–15 second sample and a generation route using POST /voices/clone with a voice ID or a reference clip. A saved clone may be visible across the workspace. Prefer a personal workspace. Confirm account access and test the selected language early. If unavailable, offer a stock voice, manual take or captions. Never silently change the speaker.
5. Generate one audio unit per short beat or natural sentence group. Cache by approved script, voice, language, pronunciation settings and version. Measure the decoded audio duration and trim only excessive edge silence. Add small pauses, then recompute the timeline. If a line runs long, shorten and resynthesize it or add relevant coverage. If short, trim the shot or hold a meaningful frame. Never cut off a word or slow down a demonstration in a misleading way.
6. With word alignment, use the cue formula **shot start = desired timeline cue − (source cue − source in) / playback rate**. For a pass indicator at 3.6 s in the source, a trim beginning at 1.2 s and the spoken word “passed” at 31.0 s, start the shot at 28.6 s at normal speed. If the shot cannot fit, adjust its trim, use a cutaway or rewrite the phrase. With no word timings, align a short clause to the shot and caption by clause. Avoid invented word-level timing.
7. Render a single validated edit list through the existing reel path where possible. Use a local renderer such as FFmpeg for crop, padding, cuts, still motion, overlays, captions, audio mix and final encoding. Generate title and diagram layers using deterministic templates. Mix the approved shutter quietly underneath narration. Use consistent audio levels, no source audio by default, and check for clipping. Target MP4 with H.264 video and AAC audio where supported by the packaged build. Verify availability in the installed app.
8. Validate output dimensions, durations, decodability, audio presence in voiced mode and absence of stale dependencies. Preview the same edit at lower resolution. Let the user trim, swap, remove, mask, lock, reorder or rerecord individual beats. Regenerate only affected assets. Export locally with a separate caption file if useful. Let the developer attach and publish manually.

### 7. Product experience

**During work** — A compact indicator shows whether screenshots, replay and camera are enabled. A single action saves the recent moment. Quietly collect useful candidates. Ask a question only when it can settle something meaningful. The source picker and pause controls must always be reachable.

**During composition** — Choose a post → Make video → choose format and narration → review a storyboard → preview → export. Each card contains a thumbnail, duration, one narration line and its evidence. Offer a single precise prompt when the most important shot is missing, such as “Show the moment you open the evidence behind a generated post.” Skip is always available. Never make a developer sort the raw collection first.

**For judges** — Seed a separate sample project with approved, matching media for each event. Label the mode and output as sample. Let the judge switch between a full project story and a focused update over the same memory. Show the reordered shots, one linked claim, and how replacing one shot updates the preview. Cache an honest sample render for offline use. Keep it distinguishable from a live generation.

### 8. Implementation order

The demo’s first milestone is a playable edit. Capture automation follows once the team knows which shots matter.

| Slice | Build | Ready when |
|---|---|---|
| A · Render a reference story | One full-project fixture, 5–8 approved assets, a typed plan, title, stills, cuts, captions, one voice and export. Probe voice access and local encoder here. | A reviewer can watch one coherent 30–45 s story with sound off and on. |
| B · Connect actual memory | Read PostPlan and verified sources, support manual import and link, implement shot selection and plan validation. | A real post generates a distinct, editable story. Changing the selected event changes relevant shots. |
| C · Capture in the background | Reuse replay, add one approved window, manual pin, stable preview still, local commit marker, SQLite associations and review controls. | Pre-commit footage survives delayed analysis. Duplicate, unsafe or stale media stays out of export. |
| D · Add the human element | Opt-in camera, shared clock, approved candid, personal voice if available, shot-level review. | Camera-off and voice-unavailable paths remain complete. |
| E · Expand intelligently | Runner integration, more category templates, diagram generator, richer semantic tagging, multilingual timing and alternative formats. | Each new feature improves a measured sample edit without weakening the core flow. |

**Hackathon cut line** — Ship A–C with a stock voice or recorded take and two templates, Full Project and Build Update. Use imported candid footage and a reviewed static diagram if needed. Add D if time permits. Only automate shots that improve the output. Delay always-on visual analysis, complex effects and a general-purpose video editor.

**Suggested ownership in the current repository**

- Inspect src/main/main.ts, src/main/controller.ts, src/main/picture.ts, src/main/reel.ts and src/studio before adding capture code. Reuse the existing capture boundary and renderer work. Keep the quick draft and legacy replay usable.
- Extend src/memory/schema.ts and the store through additive, versioned migrations. Test an existing database and keep deletion and project isolation consistent.
- Treat src/posts/retrieve.ts and src/posts/service.ts as the authority for story scope and supported claims. Expose a narrow, read-only snapshot for video directing. Keep generated media metadata separate from verified project claims.
- Suggested new TypeScript modules in src/video are capture-policy, media-index, match-events, director, validate-plan, narration, timeline and render. Keep queues lightweight and persistent locally. Give work units cancellation, deduplication and project-generation checks. Move heavy analysis and rendering off the desktop UI thread.
- Use typed IPC and asset IDs. Resolve files in a trusted process. Never run shell arguments, raw paths or effect expressions supplied by the model. Validate time ranges, crop bounds and review state at render time.

### 9. Acceptance tests and evaluation

**Golden path** — In a disposable project, show a failing retry test, save that moment, change the code, rerun the same test successfully and commit later. Confirm the explanation and add one lesson. Generate a post and then a video. The cut must show the original failure, the relevant change and the matching successful run. The narrator must distinguish a test result from a production claim. Repeat without a webcam and then with a deliberately slow model response.

| Test | Pass condition |
|---|---|
| Camera denied, no microphone or no API access | A screen-only captioned story is still possible from an approved existing plan. |
| Catch-up commit, no footage | No fresh unrelated screenshot. Offer an approved later demo or shorter edit. |
| Wrong window, lock, display change, disabled project | Capture stops or pauses, and no cross-project frames are retained. |
| Brief secret visible, a bystander or unapproved IDE chat | Asset is excluded or manually sanitized and reviewed before any external processing or export. |
| Overlapping signals, duplicate frames, out-of-order analysis | One usable clip with multiple markers. Chronology follows capture and run times. |
| Removed claim, changed answer, forgotten clip or revoked voice | Affected outputs become stale and require regeneration or removal. |
| Long speech or technical terms | No clipped words, misleading speed changes or unreadable captions. |
| Low disk, crashed renderer, cancellation, restart | No broken ready assets or duplicate render jobs. Text drafting still works. |
| Installed desktop build | Capture, playback, voice fallback and final export work outside the dev environment. |

Measure time to first preview, percentage of selected shots the builder keeps, unsupported claims, duplicate shots, missed moments, storage growth and performance during coding. For the first review, ask a viewer to name the problem, the decision and the outcome after watching once on mute. Then ask the builder whether the voice sounds like something they would actually say. Those two checks should drive the next iteration.

### References

- Prior reviewed project — https://github.com/Soemon007/chirp
- Electron window capture — https://www.electronjs.org/docs/latest/api/desktop-capturer
- Sarvam voice cloning API, reference requirements and beta status — https://docs.sarvam.ai/api/api-guides-tutorials/voice-cloning/overview
- Sarvam voice library, visibility and management — https://docs.sarvam.ai/creative-cloning-use
- FFmpeg filter reference — https://ffmpeg.org/ffmpeg-filters.html
