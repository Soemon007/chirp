# Chirp

**A desktop companion that helps you remember what you built and share how it happened.**

[![Release](https://img.shields.io/github/v/release/Soemon007/chirp)](https://github.com/Soemon007/chirp/releases/latest)
[![Windows](https://github.com/Soemon007/chirp/actions/workflows/windows.yml/badge.svg?branch=submission)](https://github.com/Soemon007/chirp/actions/workflows/windows.yml)
[![Mac](https://github.com/Soemon007/chirp/actions/workflows/mac.yml/badge.svg?branch=submission)](https://github.com/Soemon007/chirp/actions/workflows/mac.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

[![Watch the two-minute Chirp demo video](docs/screens/demo-poster.png)](docs/demo.mp4?raw=true)

Chirp is a small penguin that naps in your project folder, on the Windows taskbar or the Mac Dock. When you've fought one file for hours, undone something you built, or got new results, it wakes up and asks one question. Answer in Hindi, English, Tamil or Marathi, by voice or by typing. Chirp keeps your words in a build diary.

When it's time to post, Chirp writes from that diary, in your own words, with your commits to get the details right. It drafts for X and LinkedIn, in Hinglish and English, and opens the site with the text filled in. You press Post yourself. It can also turn a post into a narrated video, upright or landscape, from screen clips you approve.

Built for the Sarvam Year-End Hackathon, resolution 07: Post More Online.

> **Judging or just curious?** Install Chirp and choose **Try the demo project** on the first screen or in the tray menu. It needs no key, Git or folder. Tidepool, its sample answers and its posts are made up, written by hand and marked as samples. The screens and the way Chirp reacts are real.

**[Download](#download)** · **[Try it in five minutes](#try-it-in-five-minutes)** · **[How it uses Sarvam](#how-it-uses-sarvam)** · **[Full guide](docs/guide.md)** · **[Privacy](docs/privacy.md)**

## Download

**Windows is Chirp's primary platform.** New features reach the Windows download first. The Mac download is one version behind, at 1.0.0.

| Windows 10 or 11 (primary) | Mac with Apple silicon |
|---|---|
| **[Chirp-Setup.exe](https://github.com/Soemon007/chirp/releases/latest/download/Chirp-Setup.exe)** | **[Chirp-Mac.dmg](https://github.com/Soemon007/chirp/releases/latest/download/Chirp-Mac.dmg)** |

To use it on your own project, you also need [Git](https://git-scm.com). A [Sarvam key](https://dashboard.sarvam.ai) is optional: choose **Try without one** to look around with sample text.

**Windows:** double-click the installer. It needs no administrator rights. Windows may say that it doesn't know the publisher, because the installer isn't signed: choose **More info**, then **Run anyway**.

**Mac:** open the file and drag Chirp into Applications. The app isn't registered with Apple, so the first time macOS says **Apple could not verify “Chirp” is free of malware**. To open it:

1. Click **Done**, not **Move to Trash**.
2. Go to **System Settings → Privacy & Security**, scroll down to the message about Chirp and choose **Open Anyway**.
3. Confirm with **Open Anyway** and your password or Touch ID. You only do this once for each version you download.

Chirp then lives in the menu bar and on the Dock's edge.

#### What your Mac will ask you to allow

You can say no to any of these. Only the feature beside it stops working.

| Allow | What it's for | Where to turn it on later |
|---|---|---|
| **Microphone** | Answering out loud, and “Hey Chirp” | Privacy & Security → Microphone |
| **Screen & System Audio Recording** | Screenshots for posts, instant replay and Video studio. Clips have no sound. | Privacy & Security → Screen & System Audio Recording |
| **Speech Recognition** | “Hey Chirp” only. Chirp uses the Mac's own recognition, and your speech stays on the Mac. | Privacy & Security → Speech Recognition |
| **Dictation** | “Hey Chirp” only. macOS doesn't ask for this one, so turn it on yourself. | Keyboard → Dictation |
| **Keychain**, if asked | Storing your Sarvam key encrypted. Choose **Always Allow**. | It asks again when needed |

All of these are in **System Settings**. Quit Chirp from the menu bar and open it again after you allow screen recording. After an update, macOS may ask for some of them again.

The first time, Chirp offers a one-minute tour of everything it does. After that, drag your project folder onto the penguin.

## How it uses Sarvam

| Step | Sarvam product | What it does |
|---|---|---|
| Turn your answer into text | Saaras (`saaras:v4`) | Understands Hindi, English and the mix, or [Tamil or Marathi](#languages) if you choose it in the settings, and writes it in Roman letters. File and project names are passed along so it gets them right. |
| Is this worth a post? | Prism (`sarvam-prism`) | Gives a probability. Chirp speaks up at 0.7 or higher. |
| Questions, project memory, and drafts | Sarvam 105B (`sarvam-105b`) | Analyzes commits and answers for enabled projects, writes contextual questions and nudges, and drafts posts from your diary. |
| Say it out loud | Bulbul (`bulbul:v4-flash`) | Speaks the line in Hindi mixed with English. If it fails, the bubble still appears. |
| Direct a video | Sarvam 105B (`sarvam-105b`) | Selects beats and approved shots, writes and checks the spoken script, and identifies moments for emphasis. |
| Analyze an approved keyframe | Clef (`clef`) and GLM-5.3 Flash (`glm5.3-flash`) | Clef scores relevance and legibility. GLM describes what the frame shows. |
| Narrate a video | Bulbul (`bulbul:v4-flash`) | Synthesizes speech by clause at the pace set for each beat. |
| Time captions and reveals | Saaras (`saaras:v4`) | Returns word timestamps for the assembled synthesized narration when timing is enabled. |

### Languages

| | Languages |
|---|---|
| Answer out loud | Hindi, English, Hinglish, Tamil and Marathi |
| Chirp's voice, questions and posts | Hinglish and English |
| “Hey Chirp” commands | English |

Choose Tamil or Marathi in **Settings → Voice → You answer in**. It's in the Windows download. The Mac download is still version 1.0.0, so on a Mac it needs Chirp [run from the code](#run-it-from-the-code) for now. Saaras gets the language code, and your answer appears in Roman letters for you to check before it's saved.

For spoken Hinglish post nudges, Sarvam 105B can write Roman Hindi for the bubble and Devanagari for Bulbul's voice.

The commit count in lines such as "14 commits, zero posts" comes from Git: your commits since you last opened a post through Chirp. The hours and results in a question come from your saves and files. A line with any other number in it is thrown away.

Prism judges whether local commits or a burst of edits are worth a post. Project memory uses a separate Git checkpoint so it can catch up on commits even when Chirp was closed.

## Try it in five minutes

**The quickest way:** choose **Try the demo project** on the first screen or in the tray menu, or run `npm run judge` from the code. It shows [one made-up project on four days](docs/guide.md#the-demo-project): just started, stuck on a bug, results are in, and ready to ship. Type your own answer and it goes into the post. Nothing is sent to Sarvam.

**On a project of your own:** you can do the first part without a key. Use a throwaway Git repository for the practice commits.

1. Start Chirp from the installer and choose **Try without one** when it asks for a key, or run `npm start -- --mock`. Take or skip the tour, then drop your test repository on the penguin or click **Browse instead**.
2. Open a second terminal in that folder and make an empty commit. It stays on your computer as long as you don't push.
   ```
   git commit --allow-empty -m "Add a dark mode"
   ```
   The penguin pops up within about five seconds: *"Add a dark mode" ho gaya! Post kar dein?*
3. Click **Not now** and commit again, three more times. The penguin gets grumpier each time and starts counting your commits.
4. Now undo something. Put 12 lines in a file and commit, change them all and commit, then put the first version back and commit. The penguin asks what didn't work. Click **Type**, answer, and **Save**.
5. Click **Write a post**. Your answer is in the draft. Switch between Hinglish and English, check the screenshot, then click **Open X**. The post is filled in and Ctrl+V adds the picture. Close the tab without posting.

Now the real thing. Open **Settings**, **Project** and paste your Sarvam key. If you run it from the code, quit and use `npm start -- --no-cooldown`, so that you don't have to wait between questions.

6. Repeat step 4, but click **Speak** and answer in Hinglish. Saaras writes down what you said. Fix a word if it misheard, then save.
7. Click **Write a post** and check that it still sounds like you.
8. Commit something that sounds worth sharing. This time Prism decides whether the penguin comes up, Sarvam 105B writes the line and both drafts, and you hear Bulbul say it. The badge that says "sample" is gone.
9. Commit something dull, such as `Fix typo`. The penguin should stay quiet.

| If this happens | Do this |
|---|---|
| The penguin doesn't come up | Choose **Nudge me now** in the tray menu. In live mode, Prism may have decided the commit wasn't worth a post. |
| It can't hear you | Allow the microphone for desktop apps in your system's privacy settings, or type the answer. |
| No tray icon | Look behind the `^` arrow next to the clock. |
| "I can't find Git" | Install Git, open a new terminal, and start Chirp again. |
| No sound | Click the speaker on the penguin's folder to unmute it, then check the volume in the settings. Without a Sarvam key, Chirp uses your computer's own voice. |
| PowerShell says scripts are disabled | Use Command Prompt, or type `npm.cmd` instead of `npm`. |

## What it looks like

| Ignore it and it gets grumpier | It drafts in Hinglish or English | You pick the kind of post |
|---|---|---|
| ![A fed-up penguin counts your commits and tells you to post](docs/screens/fed-up.png) | ![A sample LinkedIn draft in Hinglish with editing and evidence controls](docs/screens/v2-linkedin-hinglish.png) | ![The Write a post form, with category, writing style, dates, platform and language](docs/screens/v2-compose.png) |

The pictures show sample mode, which works without a Sarvam key.

The [guide](docs/guide.md) covers the rest: [what makes it ask](docs/guide.md#when-it-asks), [project memory](docs/guide.md#project-memory), [posts with evidence](docs/guide.md#write-from-project-memory), [Video studio and “Hey Chirp”](docs/guide.md#make-a-video-from-a-verified-post), [instant replay and shorts](docs/guide.md#legacy-replay-and-shorts), and [settings](docs/guide.md#settings).

## Privacy

Chirp has no server and never posts for you. What you record, write and capture is stored on your computer. Voice answers, diary text and short, redacted Git excerpts go to Sarvam when a feature needs them, and each draft has a **What was sent** line. Screenshots for posts are never sent. Project memory, instant replay and frame analysis are off until you turn them on. [Exactly what leaves your computer](docs/privacy.md).

## Run it from the code

This works on Windows 10 or 11 and on a Mac. You need [Node.js 22 or newer](https://nodejs.org) and [Git](https://git-scm.com).

```
git clone https://github.com/Soemon007/chirp.git
cd chirp
npm install
npm start
```

- **Click the penguin**, or press **Ctrl+Shift+Y** (Cmd+Shift+Y on a Mac), to tell it something yourself.
- **Drop another folder on the penguin** at any time to move it there.
- **Turn on the instant replay** in the setup bubble or the tray menu. Then press **Ctrl+Alt+R** (Cmd+Option+R on a Mac) when something happens, to save the last 30 seconds of your screen.
- Right-click the tray icon to open the diary, write a post now, pause, take the tour again, or open the settings. Windows may keep the icon behind the `^` arrow.
- `npm run demo` opens the V2 composer with Tidepool’s sample project history. Choose **Experiment & Results** to see benchmark evidence, or try any of the seven post categories. The demo runs locally without a key and labels drafts `[sample]`.
- `npm start -- --no-cooldown` drops the waiting times. Normally Chirp leaves 30 minutes between questions and two hours before it suggests a post.

## Code

| Folder | Contents |
|---|---|
| `src/watch` | Reads Git, notices commits, long stretches, undone work and new results, decides when to ask |
| `src/core` | Sarvam calls, prompts, secret filtering |
| `src/memory` | Git checkpoints, aspect indexing, structured analysis, SQLite storage, and timeline retrieval |
| `src/main` | Electron app: tray, window, settings, diary, opening the compose page |
| `src/renderer` | The penguin, its bubble and the tour |
| `src/settings` | The settings window |
| `src/video` | Video Director, storyboard, narration pacing, media library, and test fixtures |
| `src/studio` | Screen replay, narration assembly, and local MP4 rendering with WebCodecs and [Mediabunny](https://mediabunny.dev) |
| `src/posts` | Post categories, evidence retrieval and checking |
| `test` | Unit tests, in the same folders as `src` |
| `scripts` | The build, with `package` for the installers and `smoke` for running the real app |
| `docs` | [Guide](docs/guide.md), [privacy](docs/privacy.md), [video test case](docs/video-test-case.md) and pictures |

`npm test` runs the tests. `npm run smoke` starts the real app in sample mode, takes the tour, commits to a throwaway repo, answers a question, follows it to the draft and cuts a short; GitHub runs it after every push: on Windows from the code and with the installed app, and on a Mac with the installed app. `npm run package:win` and `scripts/package/installer.nsi` build the Windows installer, and `npm run package:mac` builds the Mac one. `npm run chirp -- C:\path\to\repo` runs the Sarvam steps on any repo from the command line. Add `--asked 3 --unposted 14` to hear the fed-up version.

## Team

[Rehan](https://github.com/Soemon007) and [Atharva Vijay Gote](https://github.com/avg03).

## Licence

[MIT](LICENSE)
