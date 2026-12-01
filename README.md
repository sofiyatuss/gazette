# Sofi's Gazette

A small morning paper for a jailbroken Kindle, with **Feather** (a daily word game), **Plop** the pigeon, and **EVALUATE** built in. Everything lives in this one folder: it is the GitHub repo, the website and the Kindle app at the same time.

**Sections:** The Brain · The World · Barça · The Stars · The Reading Room (with your Substacks)

## How it works

Every morning around 5:15 (Vienna time), GitHub gathers the news and saves it as `edition.json` on your GitHub Pages. The Kindle app downloads it whenever it's on wifi and keeps it, so it works offline.

---

## 1. GitHub (iPad is fine)

1. Create a **public** repository called **`gazette`**.
2. **Add file → Upload files:** drag in everything in this folder. No subfolders, all files go at the top level.
3. **The one exception:** GitHub only runs the daily job from a special location. Tap **Add file → Create new file**, type the name `.github/workflows/daily.yml` (GitHub creates the folders as you type the slashes), and paste in the contents of `daily.yml`. Commit.
4. **Settings → Pages:** *Deploy from a branch*, branch `main`, folder **`/ (root)`**, then **Save**.
5. **Actions** tab: enable workflows if asked, then **Daily Gazette → Run workflow**.
6. Open `https://sofiyatuss.github.io/gazette/` to try the app on the iPad.

## 2. The Kindle (Mac, once)

1. Plug in the Kindle and copy this whole folder (named **`com.sofi.gazette`**) into the **`apps`** folder on the Kindle, next to WinterBreak.
2. Also copy **`Update Gazette.sh`** and **`Sofis Gazette.sh`** into the Kindle's **`documents`** folder. *Sofi's Gazette* (with Plop as its cover) appears in your library and opens the app launcher in one tap.
3. Eject. On the Kindle, tap the cart (Kindle Store) → Mesquito → ⋮ → Home to reload → **Sofi's Gazette**.

**Updating later:** tap **Update Gazette** in your Kindle library while on wifi. No computer needed.

## Using it

- **Front page:** tap a section to read; tap the right side of the page (or **Next**) to turn pages, the left side to go back. **Refresh** fetches today's edition.
- **Feather:** six guesses. Black = right letter, right spot. Dashed = in the word, wrong spot. Grey = not in the word. Earns berries for Plop.
- **Plop:** feed her berries, stroke her, tuck her in. She gets hungry and lonely over time (never ill) and keeps a diary.
- **EVALUATE:** the full game, in greyscale for e-ink. **‹ Gazette** (top left) takes you back. Solving the daily Neurdle gives Plop 5 berries with 1 clue, down to 1 berry, and 1 berry even if you don't solve it.

## Changing things

- **Name, tagline, star sign, news sources, Substacks:** `settings.json`
- **Feather words:** `words.js`
- **Arrival time:** the `cron` line in `.github/workflows/daily.yml` (times are UTC)
- **New EVALUATE version:** upload its `index.html` renamed to **`evaluate-source.html`** (replace the old one). The daily job converts it into `evaluate.html` for the Kindle, or press *Run workflow*.

## Optional: the ebook by email

Add these repository secrets (**Settings → Secrets and variables → Actions**) and the job also emails each edition to your Kindle as an ebook:

| Name | Value |
|---|---|
| `SMTP_USER` | your Gmail address |
| `SMTP_PASSWORD` | a Gmail app password (myaccount.google.com/apppasswords) |
| `KINDLE_EMAIL` | your `@kindle.com` address (add your Gmail to Amazon's approved senders) |

## What each file is

| File | What it does |
|---|---|
| `index.html`, `app.js`, `style.css`, `words.js`, `config.js`, `manifest.json`, `icon.png` | the Kindle app |
| `edition.json`, `edition.js` | today's paper (rewritten every morning) |
| `evaluate.html` | EVALUATE, converted for the Kindle |
| `evaluate-source.html` | your original EVALUATE |
| `build.py`, `settings.json`, `sample.py`, `seen.json` | gathers the news each morning |
| `kindleize-evaluate.js`, `kindle-polyfills.js` | converts EVALUATE for the Kindle |
| `daily.yml` | the daily job (copy it to `.github/workflows/daily.yml`) |
| `Update Gazette.sh` | the Kindle updater (goes in `documents`) |
| `Sofis Gazette.sh` | one-tap shortcut on the Kindle home screen (goes in `documents`) |
