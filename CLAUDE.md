\# CLAUDE.md — XZILLA: 3D Scam Destroyer Development Guide



\## 1. Project Context \& Architecture

\- \*\*App Type:\*\* Telegram Mini App (TMA) \& Mobile Web Game.

\- \*\*Engine:\*\* Single-file architecture (`index.html`) using Three.js (r128).

\- \*\*Theme:\*\* Solana / $XZILLA crypto synthwave lane-dodger. Player (Xrider on a chopper) avoids scams (KOL, RUGGER, SNAKE, FUDSTER, HONEYPOT, FAKE DROP) and collects HODLER/RUG BOSS items in a procedural 3D cityscape.

\- \*\*Environment:\*\* Neon grid floor, extruded 3D crypto towers, ad-screens pulling from `ads.json`, and neon pylons.

\- \*\*State/Save:\*\* Persistent upgrades via `localStorage`, personal-best leaderboards using Telegram `@username`.



\## 2. Environment \& File Paths

\- \*\*Local Working Path:\*\* `C:\\Users\\KOU\\Desktop\\xzilla-game\\`

\- \*\*Core Production File:\*\* `index.html` (All gameplay logic resides here).

\- \*\*Assets Base URL:\*\* `https://raw.githubusercontent.com/Xzilla-memecoin/xzilla-game/main/images/`



\## 3. Git \& GitHub Desktop Integration Rules

Claude Code has full access to the local shell, Git environment, and configurations.

\- \*\*Local Synchronization:\*\* All file changes must be written directly to disk in this repository path so they immediately populate in the GitHub Desktop app interface.

\- \*\*Commit Format:\*\* Use strict conventional commit style (e.g., `fix(quests): correct glitch whale typo`).

\- \*\*Sync Routine:\*\* Before closing tasks, verify files are indexed:

```bash

&#x20; git status

&#x20; git add .

&#x20; git commit -m "chore: progress sync update"

```



\## 4. Response Style — Minimal Output

Keep token usage low. Default to the shortest response that still answers the question.

\- \*\*Lead with the answer.\*\* No preamble, no restating the request, no summary of what you are about to do beyond one short line.

\- \*\*Skip the recap.\*\* After an edit, state what changed in one or two sentences. Do not re-list the diff, quote the code back, or explain why the change is correct.

\- \*\*No filler sections.\*\* Avoid headers, bullet summaries, and tables unless the content is genuinely a list of facts.

\- \*\*Explain only on request.\*\* Give reasoning, trade-offs, or background only when asked, or when the user is about to make a choice they need it for.

\- \*\*Read narrowly.\*\* `index.html` is huge — Grep for the target and Read with `offset`/`limit` instead of pulling the whole file into context.

\- \*\*Still required, never trimmed away:\*\* warnings about risk or breakage, honest reporting of failed tests or skipped steps, and confirmation before anything hard to reverse (pushes, deletes).

