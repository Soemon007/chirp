# What leaves your computer

**Diary answers.** Chirp records up to 29 seconds between **Speak** and **Done**. That recording goes to Sarvam to be turned into text. Chirp keeps it in memory until it has the text.

**Hands-free capture.** Your computer’s own speech recognition, on Windows or on a Mac, picks out the two capture commands locally during a session you enable. Chirp shows when the microphone is listening and discards command audio after processing. Captured screen clips are silent.

**Your diary.** Answers are stored in local SQLite under Chirp's app data. Chirp imports existing JSON diary entries and keeps their original wording. When you ask for a post, Chirp sends unused answers to Sarvam for drafting. You can delete an answer from the Diary screen.

**Project memory.** It is off by default and enabled separately for each folder. When enabled, Chirp sends selected, redacted Git excerpts and new diary answers to Sarvam for background analysis. The resulting history and evidence stay in local SQLite.

**Your work.** For a question, Sarvam can receive the project and file name, relevant timing or measurements, and the commit message. To judge and write a post, it receives selected commit messages, changed file names, a short diff excerpt, and the start of the README. Chirp skips sensitive paths such as `.env` and key files and redacts patterns that look like passwords or tokens. Secrets with unusual formats can get through. Each draft has a **What was sent** line.

**Your screen.** When the penguin suggests a post, Chirp takes a screenshot of your main screen for the post. It stays in memory on your computer and is never sent to Sarvam. You see it with the draft and can swap it for a single window or remove it. Check it for anything private before you paste. You can turn screenshots off in the settings.

**Video inputs and exports.** Chirp stores approved footage and its project links locally. The Director sends selected evidence and media metadata to Sarvam 105B. If you enable visual analysis and select **Analyze keyframe**, Chirp sends that approved frame to Clef and GLM. Bulbul receives the spoken script for stock narration. Enabling Saaras timing sends the assembled synthesized narration for word timestamps. Preview and MP4 export run locally.

**Legacy replay clips.** Instant replay is off until you turn it on. Its diary clips stay on your computer. Watch them before sharing because they may show private information. Deleting a diary entry moves its clip to the bin.

**Your key** is encrypted with your system's own storage. You can put it in a `.env` file instead; copy `.env.example` to start.

Chirp has no server and never posts for you.
