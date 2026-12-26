# Chirp

**AI can write your post. Chirp remembers your 2 AM mistake, and has the footage.**

Chirp is a small penguin that naps in your project folder, on the Mac Dock or the Windows taskbar. When something happens that only you can explain, it wakes up and asks one question: *"2 ghante, ek file. Kya toot gaya tha?"* You answer out loud, in Hindi, English or both, and go back to work. Your answer goes into a build diary.

When it's time to post, Chirp writes from that diary, in your own words, with your commits to get the details right. It drafts for X and LinkedIn, in Hinglish and English, and opens the site with the text filled in. You press Post yourself.

Turn on the instant replay and it also keeps clips of those moments, next to what you said about them, and cuts them into a short video. Put posting off, and the penguin gets pushier.

Built for the Sarvam Year-End Hackathon, resolution 07: Post More Online.

| It asks | You answer | It wants a post |
|---|---|---|
| ![A question about two hours in one file](docs/screens/ask.png) | ![The voice being recorded](docs/screens/speak.png) | ![An annoyed nudge](docs/screens/nudge-ignored.png) |

The screenshots show sample mode, which runs without a model.

## Get it on Windows

Download `Chirp-Setup.exe` from [Releases](https://github.com/Soemon007/chirp/releases) and double-click it. It needs no administrator rights. Windows may say that it doesn't know the publisher, because the installer isn't signed: choose **More info**, then **Run anyway**. You also need [Git](https://git-scm.com).

The first time, Chirp offers a one-minute tour of everything it does. After that, drag your project folder onto the penguin. Then paste a key from the [Sarvam dashboard](https://dashboard.sarvam.ai), or choose **Try without one** to look around with sample text.

## Run it from the code

This works on a Mac and on Windows 10 or 11. You need [Node.js 22 or newer](https://nodejs.org) and [Git](https://git-scm.com).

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
- `npm run demo` tries the app without a key. Drafts are marked `[sample]`.
- `npm start -- --no-cooldown` drops the waiting times. Normally Chirp leaves 30 minutes between questions and two hours before it suggests a post.

## Settings

| Section | What you can change |
|---|---|
| Look | Size of the penguin, its size while it sleeps, whether it naps in view or hides |
| Accessibility | Text size, stronger contrast, less movement |
| Voice | Hinglish or English, voice on or off, volume |
| Nudges | How often it speaks up, and whether it gets pushier |
| Clips | Instant replay, clip length, whether it saves clips by itself |
| Shortcuts | Both key combinations |
| Posts | What goes at the end of every post, screenshots |
| Project | Folder, Sarvam key, start with the computer, the tour, reset |

The settings window works with the keyboard and with screen readers. Chirp follows the system's reduced motion setting on its own.

## When it asks

| What Chirp sees | What it asks |
|---|---|
| You commit a file after 45 minutes or more of active work on it | "2 ghante, ek file. Kya toot gaya tha?" |
| A commit puts a file back to an earlier state, or deletes something you built recently | ""Poll every minute" hata diya. Kya kaam nahi aaya?" |
| The numbers in a results file changed, such as `metrics.json` or `eval/scores.csv` | "Accuracy 0.71 se 0.84. Kya badla?" |
| You click the penguin | "Kya hua? Bolo, diary mein likh doon." |

It asks once and lets it go if you click **Not now**. It can't see a decision in your head, which is what clicking the penguin is for. Time counts only while you keep saving the file; a break of more than 15 minutes is left out.

## Clips and shorts

You never know that a moment is good until it is over, so there is no record button. While the replay is on, Chirp keeps the last 30 seconds of your main screen in memory and forgets everything older. A clip is saved when you press the shortcut, and whenever Chirp spots one of the moments in the table above. It has no sound.

- The red dot on the penguin's folder means the replay is on. Click it to pause. It also stops while your screen is locked.
- Each clip sits next to your answer in the diary. When you write a post, Chirp offers the latest matching one. Drag it from the bubble into the post.
- **Make a short**, in the diary or the tray menu, picks up to five clips and cuts them into an upright video of about half a minute. Your screen runs in fast-forward under your own words, and the last clip ends at normal speed. The captions are only ever cut, never rewritten.
- Clips are ordinary MP4 files in `Movies/Chirp` or `Videos/Chirp`. Chirp stops adding its own after 60; the shortcut always works.

On a Mac, allow Chirp under System Settings, Privacy & Security, Screen & System Audio Recording, then quit and reopen it.

## See it on a Mac

`npm run preview` shows the character with made-up content. It needs no key, folder or commits: skip or take the tour, give the penguin a folder (or click **Use a sample**), and it settles in on the Dock, naps, and wakes up with three questions, one after the other. Type an answer and you will find it in the sample post. After that it wants a post, and comes back angrier each time you click **Not now**. Click the sleeping penguin to tell it something, or drag it along the Dock. It speaks with the Mac's own Hindi voice, not Sarvam's. To start over or quit, use the menu bar icon.

`npm run package:mac-preview` turns the preview into an app you can double-click, for Macs with Apple silicon.

The full app runs on a Mac too, with `npm start` or `npm run demo`.

## Try it in five minutes

You can do the first part without a key.

1. Start Chirp from the installer and choose **Try without one** when it asks for a key, or run `npm run demo`. A penguin rises above the taskbar and offers a tour. Then drop the `chirp` folder you cloned on it, or click **Browse instead**. That folder becomes its nest, and it naps there until you commit.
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

To undo the practice commits, run `git reset --soft origin/main`.

| If this happens | Do this |
|---|---|
| The penguin doesn't come up | Choose **Nudge me now** in the tray menu. In live mode, Prism may have decided the commit wasn't worth a post. |
| It can't hear you | Allow the microphone for desktop apps in your system's privacy settings, or type the answer. |
| No tray icon | Look behind the `^` arrow next to the clock. |
| "I can't find Git" | Install Git, open a new terminal, and start Chirp again. |
| No sound | Sample mode is silent. In live mode, check the volume; the bubble works without the voice. |
| PowerShell says scripts are disabled | Use Command Prompt, or type `npm.cmd` instead of `npm`. |

## How it uses Sarvam

| Step | Sarvam product | What it does |
|---|---|---|
| Turn your answer into text | Saaras (`saaras:v4`) | Understands Hindi, English and the mix, and writes it in Roman letters. File and project names are passed along so it gets them right. |
| Is this worth a post? | Prism (`sarvam-prism`) | Gives a probability. Chirp speaks up at 0.7 or higher. |
| The question, the nudge and the drafts | Sarvam 105B (`sarvam-105b`) | Asks one question about what just happened. Later writes a post for each site, in Hinglish and English, from your diary. |
| Say it out loud | Bulbul (`bulbul:v4-flash`) | Speaks the line in Hindi mixed with English. If it fails, the bubble still appears. |

Bulbul pronounces Hindi properly only in Devanagari, but people read Hinglish in Roman letters. So Sarvam 105B writes each line twice: "Post kar dein?" for the bubble and "Post कर दें?" for the voice.

The commit count in lines such as "14 commits, zero posts" comes from Git: your commits since you last opened a post through Chirp. The hours and results in a question come from your saves and files. A line with any other number in it is thrown away.

Chirp reacts to work instead of a timer. If a commit has nothing to ask about, Prism decides whether it is worth a post. So does a burst of edits followed by five quiet minutes. Amends, pulls, merges and branch switches do not.

## What leaves your computer

**Your voice.** Chirp listens only between **Speak** and **Done**, for 29 seconds at most. That recording goes to Sarvam to be turned into text. Chirp keeps it in memory until it has the text and never writes it to disk.

**Your diary.** Answers are saved with Chirp's own data on your computer, readable only by your user account. They are never in your project folder, so they can't end up in Git. When you ask for a post, the answers that haven't been used yet are sent to Sarvam. You can delete an answer in the diary.

**Project memory.** Enable it for the current folder in **Settings → Project**. Chirp indexes the current committed tree and analyzes new commits, including commits made while the app is closed. Sarvam receives bounded, redacted Git excerpts and new diary answers for that project. Chirp stores the resulting history, evidence, and original answers in local SQLite. Disabling memory stops background analysis. Your diary remains available.

**Your work.** For a question, Sarvam gets the project and file name, the time or the numbers in it, and the commit message. To judge and write a post it gets your commit messages, changed file names, a short diff excerpt and the start of the README. Chirp never sends whole files. It skips `.env`, key files and anything Git ignores, and replaces text that looks like a password or token. That filter works on patterns, so an unusual secret written into ordinary code could get through. Each draft has a "What was sent" line.

**Your screen.** When the penguin suggests a post, Chirp takes a screenshot of your main screen for the post. It stays in memory on your computer and is never sent to Sarvam. You see it with the draft and can swap it for a single window or remove it. Check it for anything private before you paste. You can turn screenshots off in the settings.

**Your clips.** The instant replay is off until you turn it on. Clips stay on your computer: they are never sent to Sarvam and nothing is uploaded. They show whatever was on your screen, which can include keys and private messages, so watch a clip or short to the end before you post it. Deleting a diary entry moves its clip to the bin.

**Your key** is encrypted with your system's own storage. You can put it in a `.env` file instead; copy `.env.example` to start.

Chirp has no server and never posts for you.

## Known limits

- X and LinkedIn links cannot attach images, so you paste the screenshot with Ctrl+V. Videos you drag in yourself.
- The clipboard holds one thing at a time. For X it holds the screenshot, because the link carries the text. For LinkedIn it holds the text until you click Copy screenshot.
- LinkedIn's prefill link is undocumented. Chirp always copies the draft too, so you can paste it.
- An answer can be 29 seconds long. **Say more** adds another.
- Chirp only knows how long you spent on a file since it was started.
- Clips show your main screen only.
- Chirp watches one folder at a time, and it has to be a Git repository.

## Code

| Folder | Contents |
|---|---|
| `src/watch` | Reads Git, notices commits, long stretches, undone work and new results, decides when to ask |
| `src/core` | Sarvam calls, prompts, secret filtering |
| `src/main` | Electron app: tray, window, settings, diary, opening the compose page |
| `src/renderer` | The penguin, its bubble and the tour |
| `src/settings` | The settings window |
| `src/studio` | A hidden window that keeps the last 30 seconds of the screen and cuts the short, with [Mediabunny](https://mediabunny.dev) |

`npm test` runs the tests. `npm run smoke` starts the real app in sample mode, takes the tour, commits to a throwaway repo, answers a question, follows it to the draft and cuts a short; GitHub runs it on Windows after every push, once from the code and once with the installed app. `npm run package:win` and `scripts/installer.nsi` build the installer. `npm run chirp -- C:\path\to\repo` runs the Sarvam steps on any repo from the command line. Add `--asked 3 --unposted 14` to hear the fed-up version.
