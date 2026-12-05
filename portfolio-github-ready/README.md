# Kidist Zewdu portfolio

A local React and Express portfolio. Profile, skills, projects and contact messages are stored in a SQLite file in `data`.

## First-time setup on Windows

1. Install a recent Node.js LTS release.
2. Open PowerShell and run `cd E:\Projects\portfolio`.
3. Run `npm.cmd install`.
4. Copy the settings: `Copy-Item .env.example .env`.
5. Open `.env` in a text editor and replace the example SESSION_SECRET with a unique random string of at least 32 characters. Keep it private. You can generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
6. Run `npm.cmd run setup` and choose a password of at least 12 characters. Password entry is hidden and you will confirm it before saving; only a bcrypt hash is stored. Setup can only be run once.
7. Run `npm.cmd run dev`. Leave the window open and visit http://127.0.0.1:5175.

Visit http://127.0.0.1:5175/dashboard and sign in with the password you chose. Edit profile text, skills and projects, and read contact messages in the inbox. The contact form saves messages locally; it does not send email. Stop the servers with Ctrl+C.

For later visits, run `npm.cmd run dev` from this folder. To check the production frontend build, run `npm.cmd run build`. Back up `data/portfolio.sqlite` if you want to preserve changes and messages. The `.env`, database, and dependencies are excluded from Git. Sessions are held in server memory and end when the server restarts. This configuration is intended for local use only, not internet deployment. The page uses Google Fonts when available, with system fallbacks.

## Change the owner password

Sign in at `/dashboard`, open the **Password** tab, and enter the current password plus a new password of 12 to 200 characters twice. The fields hide what you type. A successful change signs out all owner sessions; sign in again with the new password. Profile content, projects, skills, and inbox messages are preserved.

In Windows Command Prompt, switch drives with `cd /d E:\Projects\portfolio`. Run first-time setup before starting the development server; if the server was already running during setup, restart it to load the owner account.
