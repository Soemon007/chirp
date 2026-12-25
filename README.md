# Chirp

Chirp is a small bird that lives in the Windows taskbar and watches one project folder. When you finish something worth sharing, it pops up next to the clock and says so. If you agree, it writes the post and opens X or LinkedIn with the text filled in. You press Post yourself.

Built for the Sarvam Year-End Hackathon, resolution 07: Post More Online.

![Chirp suggesting a post](docs/screens/nudge.png)

The screenshots show sample mode, which runs without a model.

## Run it

You need Windows 10 or 11, [Node.js 22 or newer](https://nodejs.org), [Git](https://git-scm.com) and a key from the [Sarvam dashboard](https://dashboard.sarvam.ai).

```
npm install
npm start
```

Chirp asks for your project folder and your Sarvam key. After that, commit something in that folder. Within a few seconds Chirp checks whether the commit is worth a post.

- **Ctrl+Shift+Y** asks for a nudge right away. So does clicking the tray icon.
- Right-click the tray icon to change the folder or key, pause, or quit. Windows may keep the icon behind the `^` arrow.
- `npm run demo` tries the app without a key. Drafts are marked `[sample]`.
- `npm start -- --no-cooldown` lets every commit trigger a check. Normally Chirp waits two hours between nudges.

It also runs on a Mac for development.

## How it uses Sarvam

| Step | Sarvam product | What it does |
|---|---|---|
| Is this worth a post? | Prism (`sarvam-prism`) | Gives a probability. Chirp speaks up at 0.7 or higher. |
| What to say, and the drafts | Sarvam 105B (`sarvam-105b`) | Writes the spoken line and, once you say yes, a post for each site. |
| Say it out loud | Bulbul (`bulbul:v4-flash`) | Speaks the line. If it fails, the bubble still appears. |

Chirp reacts to work instead of a timer. A new commit triggers a check. So does a burst of edits followed by five quiet minutes. Amends, pulls, merges and branch switches do not.

## What leaves your computer

Chirp sends Sarvam your commit messages, changed file names, a short diff excerpt and the start of the README. It never sends whole files. It skips `.env`, key files and anything Git ignores, and replaces text that looks like a password or token. That filter works on patterns, so an unusual secret written into ordinary code could get through. Each draft has a "What was sent" line.

Your key is encrypted with Windows' own storage. You can put it in a `.env` file instead; copy `.env.example` to start.

Chirp has no server and never posts for you.

## Known limits

- X and LinkedIn links cannot attach images or video. Drag those in yourself.
- LinkedIn's prefill link is undocumented. Chirp always copies the draft too, so you can paste it.
- Chirp watches one folder at a time, and it has to be a Git repository.

## Code

| Folder | Contents |
|---|---|
| `src/watch` | Reads Git, notices commits and edits, decides when to ask |
| `src/core` | Sarvam calls, prompts, secret filtering |
| `src/main` | Electron app: tray, window, settings, opening the compose page |
| `src/renderer` | The bird and its bubble |

`npm test` runs the tests. `npm run chirp -- C:\path\to\repo` runs the Sarvam steps on any repo from the command line.
