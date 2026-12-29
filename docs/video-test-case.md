# Chirp Director test case

The Tidepool fixture contains synthetic project memory and approved source media. The polling version fails a harbor refresh test. The cached version passes the same test, and the recorded comparison is 84 ms versus 42 ms on the same fixture.

## Inputs

| File | What it shows |
| --- | --- |
| `project-memory.sqlite` | Two development events, evidence, and verified drafts for Full Project and Build Update |
| `fixture.json` | Project and draft IDs, asset links, and input checksums |
| `inputs/01-polling-baseline.png` | The initial polling approach |
| `inputs/02-polling-test-fails.mp4` | A five-second run of the first refresh test |
| `inputs/03-stale-entry-cache.png` | The choice to refresh stale entries only |
| `inputs/04-cached-retest-passes.mp4` | A five-second rerun that passes |
| `inputs/05-benchmark.png` | The matched 84 ms and 42 ms results |

The `video-media/` directory holds the copies linked by Chirp’s database. Keep it beside the database and manifest when moving the fixture. The database contains zero storyboards before a run. Chirp works from a disposable copy of the fixture.

## Run against the live Director on Windows

From the Chirp repository in PowerShell, point the packaged app at the fixture folder. Chirp reads `SARVAM_API_KEY` from the environment or the repository’s `.env` file.

```powershell
$fixture = (Resolve-Path .\smoke\Chirp-Director-Test).Path
& .\release\Chirp-win32-x64\Chirp.exe "--video-fixture=$fixture" --live-director
```

To launch from source after `npm run build`, use `& .\node_modules\.bin\electron.cmd . "--video-fixture=$fixture" --live-director`. For an offline run, omit `--live-director` and look for **Director: local**. The live test expects **Director: Sarvam 105B**. If 105B fails, the live run shows an error so the test can be retried.

1. In **Full Project**, choose **Generate storyboard**. Check the Director label and inspect the chosen beats. The story should place the polling failure before the cached result. The Director chooses the shots from the supplied inputs at run time.
2. Choose **Preview video**. Check the opening title, portrait playback and readable captions. With Saaras timing enabled, the **FAIL** and **PASS** frames should appear by the corresponding spoken claim. Without usable alignment, the relevant clip opens on its verified result.
3. Choose **Build Update sample** and generate again. The shorter story should focus on the cache change and the passing retest. If it begins with a still, swap to the matching retest clip and try trimming it. Generate a fresh preview after an edit.
4. On Windows, select **Local sample voice** to exercise the narration track. Preview, then **Export MP4**. Verify the exported video plays at 1080×1920, the narration is audible when enabled, and the captions preserve the evidence. The benchmark can support a claim about this fixture’s timings.

To regenerate the input folder, run `npm run fixture:video` with FFmpeg on PATH. Supply a new destination after `--` if the default folder exists. The prepared folder can be opened and rendered without FFmpeg.

The automated case runs both presets in separate temporary profiles, confirms the Director selected a clip and the passing result, and verifies each exported video. Use the following command from the repository with the packaged app.

```powershell
$env:CHIRP_EXE = (Resolve-Path .\release\Chirp-win32-x64\Chirp.exe).Path
node .\scripts\smoke\smoke-video.mjs "--fixture=$fixture" --live-director --export
```

To require verified conversational narration, add `--editorial`. To test the evidence-card opening, generate the separate Branchlog fixture with `npm run fixture:video -- --evidence-card` and run the following from the repository.

```powershell
$branchlog = (Resolve-Path .\smoke\Chirp-Evidence-Card-Test).Path
node .\scripts\smoke\smoke-video.mjs "--fixture=$branchlog" --evidence-card --live-director --editorial --preset=build_update --export
```

For adaptive pacing, generate the marked fixture with `npm run fixture:video -- smoke/Chirp-Adaptation-Test`. Run the packaged full-project case with `--adaptive --live-director --editorial --preset=full_project --export` and the new fixture path. It checks that ordinary beats keep moving, important beats slow down, and both outcomes and the benchmark callout match timestamps on the assembled narration.

For a prepared RetryGuard fixture, pass `--retryguard --fixture=<directory> --preset=full_project --export --output-dir=<directory>`. Add `--live-director` to exercise Sarvam 105B, Bulbul and Saaras. Review and approve any candid footage in the disposable test fixture before expecting it to appear. Its role is atmosphere. The export directory receives the MP4 and a JSON report with the story beats, used and unused assets, cut times, source offsets, reveal timing, effect gain and pause durations. Use `--saved-v1` with a fixture that already contains a V1 storyboard to test preview and export without regeneration.

Pass `--format=both` to preview and export 9:16 and 16:9 from the same open storyboard. The smoke test checks that switching formats retains the plan and narration duration. Pass `--saved-v2` to use a reviewed V2 storyboard from the fixture. In either format, inspect the reveal frame and its caption, then check that an unillustrated reflection holds the verified payoff frame.
