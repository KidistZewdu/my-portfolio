# Kidist Zewdu portfolio

A React and TypeScript portfolio with an Express API, editable owner content, a private contact inbox and password management. Visitors can browse the portfolio without an account. Only the owner signs in at `/dashboard`.

Local development uses SQLite. Vercel uses hosted PostgreSQL for content, messages, login sessions and rate limits. Contact messages are saved to the private inbox; the app does not send email. No local owner account, password hash, database or private inbox is included in this repository.

## Local setup on Windows

Use Node.js 24 LTS. In **Command Prompt**, switch to the project with:

```cmd
cd /d E:\Projects\portfolio
npm.cmd ci
copy .env.example .env
```

In PowerShell, use `cd E:\Projects\portfolio` and `Copy-Item .env.example .env` instead. Use the folder containing this README if your checkout has a different name.

1. Open `.env` privately and replace `SESSION_SECRET` with a unique random value of at least 32 characters. Generate one in your own terminal with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Do not share a screenshot of it.
2. Leave `DATABASE_URL` blank for local SQLite.
3. Run `npm.cmd run setup`. Choose and confirm your owner password of 12 to 200 characters. Password entry is hidden; only its bcrypt hash is stored. Existing owner accounts cannot be replaced by setup.
4. Run `npm.cmd run dev` and open http://127.0.0.1:5175. Keep the terminal open while using the app.
5. Sign in at http://127.0.0.1:5175/dashboard to edit content and read messages. Use the Password tab to change your password; a successful change signs out every owner session.

For later visits run `npm.cmd run dev`. Stop it with Ctrl+C. Run setup before starting a local server; restart the server if setup ran while it was open. Back up `data/portfolio.sqlite` while the local server is stopped. The first migration to the hosting-compatible schema also preserves a private backup beside this file. The `.env`, database files, `.vercel` settings and dependencies are ignored by Git.

## Deploy the full application on Vercel

The public frontend and `/api` are deployed together. The configuration includes routing for `/dashboard`, Vite output and a Node API function. A frontend-only upload is insufficient for the dashboard and contact form.

1. In your Vercel account, import `KidistZewdu/my-portfolio`, or open its existing project. Select the deployment branch containing these changes for a preview first. Set the root directory to the repository root, framework **Vite**, build command `npm run build`, output directory `dist`, and Node.js **24.x**. The versioned `vercel.json` supplies the build and routing settings.
2. Connect a dedicated hosted PostgreSQL database through Vercel Storage/Marketplace (for example, Neon). Review the provider's plan before accepting; this repository does not purchase a plan. Use a separate database for preview tests so they cannot change your live inbox or content.
3. Configure private server environment variables for the intended deployment environment: `DATABASE_URL` (the provider's pooled PostgreSQL connection string, including its required TLS settings), `SESSION_SECRET` (a fresh random value of at least 32 characters), and optionally `APP_ORIGIN` (your exact public HTTPS origin, without a trailing slash). Also set `NODEJS_HELPERS=0` so Express handles the request body and enforces its JSON size limit. Never prefix secrets with `VITE_`, commit them, or paste them into an issue or chat.
4. For the hosted owner account, put that same hosted `DATABASE_URL` in your private local `.env`, then run `npm.cmd run setup:hosted` from the project folder. Enter a new password privately when prompted. This initializes the online tables and creates the owner directly in the database; there is no public registration endpoint. It does not upload your local SQLite database or messages. Restore a blank `DATABASE_URL` afterward if you want to continue local development against SQLite.
5. Deploy the preview. Open its URL without signing in to Vercel; deployment protection may need to be adjusted in the Vercel dashboard for the final public site. Confirm the site loads, all skill logos appear, the contact form saves a synthetic message, `/dashboard` signs in, and the message appears in its inbox.
6. Redeploy or restart the function and verify the saved message and edited content remain. Check sign-out and password change. Once the preview passes, deploy to production with the production database and variables, then verify again. Keep private messages out of preview screenshots.
7. Under the project's Domains settings, choose an available address based on your name, such as `kidist-zewdu.vercel.app`. This is only an example until Vercel confirms availability. A separately purchased custom domain can be connected later.

Vercel must have `DATABASE_URL`; the API deliberately refuses to create a temporary SQLite database there. It also requires `SESSION_SECRET`. Production cookies require HTTPS. Database-backed sessions survive function restarts; changing the owner password invalidates sessions across instances. Login and contact limits are shared between instances. Expired sessions and request counters are cleaned up during use.

Only public profile text, skills and project descriptions seed a new database. Existing database content is preserved on subsequent starts. Your original local owner password and local inbox remain separate from the online account. GetLeads and UnifiedCare have AI integrations; SkillGraph and LogShield currently use rules. UnifiedCare's national-ID references are unverified and do not constitute a live Fayda integration.

## Checks

```cmd
npm.cmd test
npm.cmd run build
```

The hosting tests use isolated synthetic data. They cover SQLite migration, PostgreSQL queries using PGlite, persistence across restarts, shared sessions, private inbox access, password invalidation, origin checks, secure cookies and contact limits. They do not connect to your real databases. Actual Vercel routing and the hosted provider connection must also be checked on a deployment.

The site uses Google Fonts when available, with system fallbacks. Skill-logo licensing details are included with the public assets.
