# Chirp

Chirp is a small bird that lives in your project folder, on the Mac Dock or the Windows taskbar. It naps there while you work. When you finish something worth sharing, it wakes up and says so. If you agree, it writes the post in Hinglish and English, and opens X or LinkedIn with the text filled in and a screenshot ready to paste. You press Post yourself.

Chirp speaks Hinglish. It starts out friendly and gets pushier each time you put it off, until you open a post.

Built for the Sarvam Year-End Hackathon, resolution 07: Post More Online.

| First time | After you ignore it |
|---|---|
| ![A friendly nudge](docs/screens/nudge.png) | ![An annoyed nudge](docs/screens/nudge-ignored.png) |

The screenshots show sample mode, which runs without a model.

## Run it

You need Windows 10 or 11, [Node.js 22 or newer](https://nodejs.org), [Git](https://git-scm.com) and a key from the [Sarvam dashboard](https://dashboard.sarvam.ai).

```
git clone https://github.com/Soemon007/chirp.git
cd chirp
npm install
npm start
```

Chirp asks for your project folder and your Sarvam key. After that, commit something in that folder. Within a few seconds Chirp checks whether the commit is worth a post.

- **Ctrl+Shift+Y** asks for a nudge right away. So does clicking the tray icon.
- Right-click the tray icon to change the folder, key or language (Hinglish or English), turn screenshots off, pause, or quit. Windows may keep the icon behind the `^` arrow.
- `npm run demo` tries the app without a key. Drafts are marked `[sample]`.
- `npm start -- --no-cooldown` lets every commit trigger a check. Normally Chirp waits two hours between nudges.

## See it on a Mac

`npm run preview` shows the character with made-up content. It needs no key, folder or commits: give the bird a folder (or click **Use a sample**), and it settles in on the Dock, naps, and wakes up with something to say. It comes back angrier each time you click **Not now**, and opens a sample draft when you pick X or LinkedIn. Click the sleeping bird to wake it, or drag it along the Dock. It speaks with the Mac's own Hindi voice, not Sarvam's. To start over or quit, use the menu bar icon.

`npm run package:mac-preview` turns the preview into an app you can double-click, for Macs with Apple silicon.

The full app runs on a Mac too, with `npm start` or `npm run demo`.

## Try it in five minutes

You can do the first part without a key.

1. Run `npm run demo`. A bird rises above the taskbar. Drop the `chirp` folder you just cloned on it, or click **Choose folder**. That folder becomes its nest, and it naps there until you commit.
2. Open a second terminal in that folder and make an empty commit. It stays on your computer as long as you don't push.
   ```
   git commit --allow-empty -m "Add a dark mode"
   ```
   The bird pops up within about five seconds: *"Add a dark mode" ho gaya! Post kar dein?*
3. Click **Not now** and commit again, three more times. The bird gets grumpier each time and starts counting your commits.
4. Click **X**. Switch between Hinglish and English, check the screenshot, then click **Open X**. The post is filled in and Ctrl+V adds the picture. Close the tab without posting.

Now the real thing. Right-click the tray icon and quit, then run `npm start -- --no-cooldown` and paste your Sarvam key.

5. Commit something that sounds worth sharing. This time Prism decides whether the bird comes up, Sarvam 105B writes the line and both drafts, and you hear Bulbul say it. The badge that says "sample" is gone.
6. Commit something dull, such as `Fix typo`. The bird should stay quiet.

To undo the practice commits, run `git reset --soft origin/main`.

| If this happens | Do this |
|---|---|
| The bird doesn't come up | Press Ctrl+Shift+Y. In live mode, Prism may have decided the commit wasn't worth a post. |
| No tray icon | Look behind the `^` arrow next to the clock. |
| "I can't find Git" | Install Git, open a new terminal, and start Chirp again. |
| No sound | Sample mode is silent. In live mode, check the volume; the bubble works without the voice. |
| PowerShell says scripts are disabled | Use Command Prompt, or type `npm.cmd` instead of `npm`. |

## How it uses Sarvam

| Step | Sarvam product | What it does |
|---|---|---|
| Is this worth a post? | Prism (`sarvam-prism`) | Gives a probability. Chirp speaks up at 0.7 or higher. |
| What to say, and the drafts | Sarvam 105B (`sarvam-105b`) | Writes the spoken line in Hinglish and, once you say yes, a post for each site in Hinglish and English. |
| Say it out loud | Bulbul (`bulbul:v4-flash`) | Speaks the line in Hindi mixed with English. If it fails, the bubble still appears. |

Bulbul pronounces Hindi properly only in Devanagari, but people read Hinglish in Roman letters. So Sarvam 105B writes each line twice: "Post kar dein?" for the bubble and "Post कर दें?" for the voice.

The commit count in lines such as "14 commits, zero posts" comes from Git: your commits since you last opened a post through Chirp. A line with any other number in it is thrown away.

Chirp reacts to work instead of a timer. A new commit triggers a check. So does a burst of edits followed by five quiet minutes. Amends, pulls, merges and branch switches do not.

## What leaves your computer

Chirp sends Sarvam your commit messages, changed file names, a short diff excerpt and the start of the README. It never sends whole files. It skips `.env`, key files and anything Git ignores, and replaces text that looks like a password or token. That filter works on patterns, so an unusual secret written into ordinary code could get through. Each draft has a "What was sent" line.

When the bird comes up, Chirp takes a screenshot of your main screen for the post. It stays in memory on your computer and is never sent to Sarvam. You see it with the draft and can swap it for a single window or remove it. Check it for anything private before you paste. You can turn screenshots off in the tray menu.

Your key is encrypted with Windows' own storage. You can put it in a `.env` file instead; copy `.env.example` to start.

Chirp has no server and never posts for you.

## Known limits

- X and LinkedIn links cannot attach images, so you paste the screenshot with Ctrl+V. Videos you drag in yourself.
- The clipboard holds one thing at a time. For X it holds the screenshot, because the link carries the text. For LinkedIn it holds the text until you click Copy screenshot.
- LinkedIn's prefill link is undocumented. Chirp always copies the draft too, so you can paste it.
- Chirp watches one folder at a time, and it has to be a Git repository.

## Code

| Folder | Contents |
|---|---|
| `src/watch` | Reads Git, notices commits and edits, decides when to ask |
| `src/core` | Sarvam calls, prompts, secret filtering |
| `src/main` | Electron app: tray, window, settings, opening the compose page |
| `src/renderer` | The bird and its bubble |

`npm test` runs the tests. `npm run smoke` starts the real app in sample mode, commits to a throwaway repo and follows a nudge to the draft; GitHub runs it on Windows after every push. `npm run chirp -- C:\path\to\repo` runs the Sarvam steps on any repo from the command line. Add `--asked 3 --unposted 14` to hear the fed-up version.
