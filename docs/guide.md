# Using Chirp

Everything Chirp can do, in detail. For a quick look, start with the [README](../README.md).

## Settings

![The settings window, open on the project folder and the Sarvam key](screens/settings.png)

| Section | What you can change |
|---|---|
| Project | Folder, Sarvam key, project memory |
| Penguin | Size of the penguin, its size while it sleeps, whether it naps in view or hides |
| Voice | Chirp speaks Hinglish or English. You answer in Hindi or English, Tamil, or Marathi. Voice on or off, volume. The speaker on the penguin's folder and the tray menu mute it too, and it stays muted until you change it |
| Nudges | How often it speaks up, and whether it gets pushier |
| Clips | Instant replay, clip length, automatic clip saving, and access to Video studio |
| Posts | What goes at the end of every post, screenshots |
| Shortcuts | Both key combinations |
| Accessibility | Text size, stronger contrast, less movement |
| General | Start with the computer, the tour, reset |

The settings window works with the keyboard and with screen readers. Chirp follows the system's reduced motion setting on its own.

## The demo project

For a quick look without a key, Git or a folder, choose **Try the demo project** on the first screen or in the tray menu, or run `npm run judge` from the code. It opens Tidepool, a made-up tide app, on four different days:

| Day | What happened | What Chirp does |
|---|---|---|
| 1, just started | The first version works | Suggests a first post |
| 2, stuck on a bug | Two hours in one file | Asks what broke, and turns the answer into a post |
| 4, results are in | Battery use fell from 9% to 2% an hour | Asks what changed |
| 5, ready to ship | 14 commits and no post | Gets fed up, and drafts the launch post from the whole diary |

The project, the sample answers and the posts were written by hand and are marked as samples. The screens and the way Chirp reacts are the real ones. Type your own answer on day 2 or 4 and it goes into the post. The demo sends nothing to Sarvam and leaves your own project and diary alone.

## When it asks

| What Chirp sees | What it asks |
|---|---|
| You commit a file after 45 minutes or more of active work on it | "2 ghante, ek file. Kya toot gaya tha?" |
| A commit puts a file back to an earlier state, or deletes something you built recently | ""Poll every minute" hata diya. Kya kaam nahi aaya?" |
| The numbers in a results file changed, such as `metrics.json` or `eval/scores.csv` | "Accuracy 0.71 se 0.84. Kya badla?" |
| You click the penguin | "Kya hua? Bolo, diary mein likh doon." |

It asks once and lets it go if you click **Not now**. It can't see a decision in your head, which is what clicking the penguin is for. Time counts only while you keep saving the file; a break of more than 15 minutes is left out.

## Project memory

Open **Settings → Project → Project memory** to enable it for the selected folder. Chirp indexes the current committed tree, then analyzes new commits, including ones it catches up on after you reopen the app. The timeline starts when you enable it.

Chirp groups related changes by project area and keeps evidence for approaches, experiments, outcomes, and measurements. It can ask a follow-up when a commit leaves an important question open. Your answer can confirm or correct its interpretation.

The Diary screen shows your original answers. They are saved locally before background analysis runs, so you can read them even if analysis is still pending. Disabling project memory stops background analysis and leaves the diary available.

## Write from project memory

Choose **Write a post**, select a category and scope, then choose X or LinkedIn and a writing style. **Full Project** shows the dates Chirp’s recorded memory covers and accepts earlier milestones you provide. If the story needs more context, you can answer a follow-up or skip it.

Open **Post evidence** on the draft to inspect its claims and sources. You can save edits, regenerate from the same story, or reopen a saved draft. If there is too little memory, choose **Quick draft** to use recent Git activity and diary entries.

| Set up a draft | LinkedIn in Hinglish | LinkedIn in English |
|---|---|---|
| ![The Write a post form, with category, writing style, dates, platform and language](screens/v2-compose.png) | ![A sample Tidepool draft in Hinglish with editing and evidence controls](screens/v2-linkedin-hinglish.png) | ![The same Tidepool draft in English with an Open LinkedIn button](screens/v2-linkedin-english.png) |

## Make a video from a verified post

The first time you open Video studio, a short tour points at each step. **How it works**, at the top of the window, brings it back.

1. Open **Video studio** from the Chirp tray. Select the project window, check the crop preview, and start capture. Add a mask if the window includes private content. The studio and tray show when capture is active.
2. Take a screenshot, record an eight-second screen clip, or save the recent replay. To use hands-free capture, enable **Voice Capture** for that session and say “Hey Chirp, take a screenshot” or “Hey Chirp, record a clip.” This uses the computer’s own English speech recognition, and what you say stays on the computer. On a Mac it comes with the installed app, and Dictation has to be on under **System Settings → Keyboard**. The microphone listens during the enabled session. Keep that window open and work in it or in any other. Chirp makes a sound when it saves something, and the studio shows the last words it heard, which helps if a command doesn’t work. Clips contain silent screen footage.
3. Review each candidate before approving it. Import existing media and attach evidence to its project event. Mark later footage as a **Later demo** and neutral candid footage as **Atmosphere**. Use **Focus area** to frame a detail. With visual analysis enabled, **Analyze keyframe** sends the approved frame to Clef for shot scores and to GLM-5.3 Flash for a description, storytelling roles and suggested focus areas. Review frames for private content before sending them.
4. Open a verified post and choose **Make video**. Pick **Full Project** or **Build Update**, then select **Generate storyboard**. Sarvam 105B plans an opening title and hook, chooses beats and approved shots, and checks the script against its evidence. A beat can contain several shots under one narration line. Add, swap or trim shots, reorder beats, and lock anything to keep during regeneration. A coding clip can include an approved candid clip as a face-cam or split view.
5. Choose **Bulbul creator voice**, captions only, or attach recorded takes. Select **Portrait (9:16)** for a 1080×1920 video or **Landscape (16:9)** for a 1920×1080 website video. Watch the preview for that format, then choose **Export MP4**. Both formats use the same storyboard and approved media. Chirp checks the draft and media again before saving. Attach the exported file yourself when you are ready to share it.

### Adaptive narration and timed reveals

The Director keeps ordinary Bulbul narration around **1.42×**. It can slow an important clause around a technical decision, setback, result, or measurement. The storyboard shows the pace and planned pause for each clause. Chirp trims synthesis padding before adding those pauses, then cuts each voiced shot to the assembled narration.

To time a reveal, enter **Reveal at source second** and its **Spoken reveal phrase** on the clip, then apply that shot’s timing. Enable **Use Saaras for caption and reveal timing** and preview the video. Saaras aligns the assembled narration. Chirp uses the marked source frame by the matching outcome phrase. When timing is unavailable, it shows the verified completed segment or uses other evidence. Verified measurements can appear as timed result cards.

Open **Video effects** to control transition effects, camera-click volume, flash and reduced motion. Shutter sounds are mixed locally at screenshot cuts after narration alignment.

### Try the Tidepool fixture

Run `npm run demo` to try both presets offline. On Windows and on a Mac, the demo can use the computer’s own voice.

For a repeatable live test, generate a fixture with a prepared SQLite database, verified drafts, three stills, and two short clips. Install FFmpeg on PATH to generate these inputs. The renderer plays and exports the prepared fixture without FFmpeg.

```powershell
npm run fixture:video -- smoke/Chirp-Adaptive-Test
npm run smoke:video -- --fixture=smoke/Chirp-Adaptive-Test --live-director --editorial --adaptive --export --preset=full_project
```

Set `SARVAM_API_KEY` in the environment or in the repository’s `.env` file. The smoke test starts from a disposable fixture copy, generates the storyboard with live Sarvam 105B, checks the reveals, and prints the exported MP4 path. Set `CHIRP_EXE` to test a packaged executable. [Director test case](video-test-case.md)

The verified Tidepool export ran **17.45 seconds**, up from the **13.33-second Creator Cut**, using the same project evidence. The Windows build exported **1080×1920 H.264 video with AAC narration**, timed the **FAIL**, **PASS**, and **42 ms** reveals to speech, and held the ending for about **392 ms**.

## Legacy replay and shorts

While instant replay is on, Chirp keeps a rolling buffer of your main screen in memory. It defaults to 30 seconds, and you can choose 15, 30, or 60 seconds in **Settings → Clips**. Use the shortcut to save the current buffer. Chirp can also save a clip when it notices a moment worth asking about. Clips have no sound.

- The red dot on the penguin's folder means the replay is on. Click it to pause. It also stops while your screen is locked.
- Each clip sits next to your answer in the diary. When you write a post, Chirp offers the latest matching one. Drag it from the bubble into the post.
- **Make a short**, in the diary or the tray menu, picks up to five clips and cuts them into an upright video of about half a minute. Your screen runs in fast-forward under your own words, and the last clip ends at normal speed. The captions are only ever cut, never rewritten.
- Clips are ordinary MP4 files in `Movies/Chirp` or `Videos/Chirp`. Chirp stops adding its own after 60; the shortcut always works.

On a Mac, the replay and Video studio both need permission: allow Chirp under System Settings, Privacy & Security, Screen & System Audio Recording, then quit and reopen it. When you run it from the code, it is listed as Electron or as your terminal.

## Preview the character on a Mac

`npm run preview` shows the character with made-up content. It needs no key, folder or commits: skip or take the tour, give the penguin a folder (or click **Use a sample**), and it settles in on the Dock, naps, and wakes up with three questions, one after the other. Type an answer and you will find it in the sample post. After that it wants a post, and comes back angrier each time you click **Not now**. Click the sleeping penguin to tell it something, or drag it along the Dock. It speaks with the Mac's own Hindi voice, not Sarvam's. To start over or quit, use the menu bar icon.

`npm run package:mac-preview` turns the preview into an app you can double-click, for Macs with Apple silicon.

The full app runs on a Mac too, with `npm start` or `npm run demo`.

## Known limits

- X and LinkedIn links cannot attach images, so you paste the screenshot with Ctrl+V. Videos you drag in yourself.
- The clipboard holds one thing at a time. For X it holds the screenshot, because the link carries the text. For LinkedIn it holds the text until you click Copy screenshot.
- LinkedIn's prefill link is undocumented. Chirp always copies the draft too, so you can paste it.
- An answer can be 29 seconds long. **Say more** adds another.
- Chirp only knows how long you spent on a file since it was started.
- Legacy instant replay captures the main screen. Video studio captures the window and crop you approve.
- Chirp watches one folder at a time, and it has to be a Git repository.
