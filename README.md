# Project Fibre — Blog Editor & Publisher

A static, browser-based Markdown editor and GitHub publisher designed for blogs hosted on **GitHub Pages**. Write posts in a rich-text or raw Markdown editor, preview them live, keep unpublished drafts synced on a separate branch, and commit updates straight to your blog repository's JSON data file—no backend server required.

## How It Works

This setup uses a **two-repository workflow**:

1. **Publisher Repository (this repo):** Hosts this static React + Vite editor on GitHub Pages (or locally).
2. **Blog Repository (your main site, e.g. `Project_Fibre_Blog`):** Holds your blog frontend, images, published posts (`src/data/posts.json` on `main`), and optional unpublished drafts (`src/data/drafts.json` on `drafts`).

When you click **Publish to GitHub**, the editor reads the latest `posts.json` via the GitHub REST API, updates or prepends your post (preserving the original `slug`, `publishedDate`, and any extra fields when editing an existing post), and commits the updated file directly from your browser using a Fine-Grained Personal Access Token.

### Key Features

- **Rich Text & Raw Markdown modes** with synced round-tripping and live split-pane preview.
- **Formatting & embeds:** headings, bold/italic/underline/strikethrough, highlight, `<small>`, alignment (including blockquote-safe centering), callouts (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`), inline/block LaTeX math via KaTeX, code blocks, YouTube/Vimeo embeds, sanitized author HTML, and **Kit (ConvertKit)** JS/HTML form embeds.
- **Automatic Table of Contents & anchor IDs:** H2/H3 headings get clean URL-safe `id` attributes with scroll offset padding, and posts with 3+ H2 headings (or `[toc]` / `<!-- toc -->`) render an **In This Guide** TOC box.
- **Repository-relative image paths:** Embed images stored in your blog repo (for example `/images/hero.jpg` or `public/assets/photo.png`), browse repo images directly, and preview them in the editor.
- **Edit-safe publishing:** Updating an existing post preserves its original `slug` and `publishedDate`, with an optional `updatedDate` toggle.
- **Multi-draft syncing:** Save multiple drafts locally in the browser and sync them to a separate branch (default `drafts`) on your blog repo.

---

## Using This for Your Own GitHub Pages Blog

### 1. Fork or Copy This Repository

1. Create a new repository on GitHub (or fork this one) for your publisher app.
2. In GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. The included workflow at `.github/workflows/deploy.yml` builds the app, sets `VITE_BASE_PATH` automatically from your Pages URL, disables Jekyll with `.nojekyll`, and deploys `./dist`.
   - If you deploy somewhere else, `vite.config.ts` defaults to `base: './'` on build, or you can set `VITE_BASE_PATH=/your-repo-name/`.

### 2. Create a Fine-Grained GitHub Personal Access Token

1. Visit **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Choose an expiration date (you can record it in the editor's Settings drawer to get renewal reminders).
3. Under **Repository access**, select **Only select repositories** and choose **only your blog repository** (for example `your-blog-repo`).
4. Under **Repository permissions**, set **Contents** to **Read and write**. Leave all other permissions off.
5. Generate and copy the token (it starts with `github_pat_`).

### 3. Connect the Editor to Your Blog Repo

Open your deployed publisher site, click **Settings**, and fill in:

- **GitHub Owner / Username:** Your GitHub username or org name.
- **Repository Name:** Your blog repository name (default: `Project_Fibre_Blog`).
- **Posts JSON File Path:** Path to your posts array (default: `src/data/posts.json`).
- **Published Branch:** Branch your live blog builds from (default: `main`).
- **Drafts JSON File Path / Drafts Branch:** Where unpublished drafts sync (defaults: `src/data/drafts.json` on `drafts`).
- **GitHub Fine-Grained Personal Access Token:** Paste your token and click **Test Connection**.

If `src/data/posts.json` does not exist yet, it will be created on your first publish. If the `drafts` branch does not exist yet, it is created automatically when you sync or save a draft.

### 4. Expected `posts.json` Schema

Your blog frontend should read a JSON array of post objects shaped like:

```json
[
  {
    "id": "unique-post-id",
    "slug": "my-post-slug",
    "title": "My Post Title",
    "date": "2026-12-28",
    "publishedDate": "2026-12-28",
    "updatedDate": "2026-12-30",
    "category": "Guides",
    "tags": ["Guides", "Weaving"],
    "excerpt": "Short summary shown on blog cards.",
    "content": "## Heading\n\nMarkdown post body...",
    "createdAt": "2026-12-28T12:00:00.000Z",
    "updatedAt": "2026-12-30T12:00:00.000Z"
  }
]
```

`updatedDate` is only included when you opt into setting it during an update. Any custom extra fields already present on a post in `posts.json` are preserved on update.

### 5. Localizing Branding for Your Own Blog

If you are adapting this repo for your own site, update these files:

- `index.html` — page `<title>` and meta description.
- `src/utils/storage.ts` — `DEFAULT_GITHUB_SETTINGS` (`repo`, `path`, `branch`, `draftsBranch`, `draftsPath`).
- `src/App.tsx` — header brand wordmark (`Project Fibre`).
- `src/components/MarkdownPreview.tsx` — preview styling and Table of Contents colors.

---

## Privacy & Security Model

- **No hardcoded secrets:** This repository contains no API keys, tokens, or passwords. Environment placeholders live in `.env.example`, and `.env*` files are gitignored.
- **Browser-only token storage:** Your GitHub token is sent directly from your browser to `https://api.github.com` and stored only in that browser's `localStorage`. It is never committed to source code or sent to any third-party server. Use a short-lived, single-repository Fine-Grained PAT (`Contents: Read and write` only) and clear it in **Settings → Clear / Replace Token** on shared devices.
- **Are drafts or blog posts hidden without a key?**
  - **Inside the publisher UI:** Loading `posts.json` or syncing `drafts.json` from GitHub requires your Personal Access Token. Local drafts saved in the browser are stored unencrypted in `localStorage`, so anyone using the same unlocked browser profile can view them in the editor.
  - **On GitHub itself:** If your blog repository is **public** (required for GitHub Pages on the free plan), **both** the published `main` branch (`posts.json`) **and** the unpublished `drafts` branch (`drafts.json`) are **publicly readable on GitHub without a key**.
  - **Keeping drafts truly private:** Either make the blog repository private (available for GitHub Pages on paid GitHub plans), keep unpublished drafts local-only in your browser, or sync drafts to a separate private repository.
- **Content sanitization:** Preview rendering sanitizes author HTML, restricts URLs and control characters, disables KaTeX trust mode, enforces `rel="noopener noreferrer"` on `target="_blank"` links, and renders Kit embeds inside sandboxed iframes without `allow-same-origin`.
- **Clean `public/` folder:** Anything placed in `public/` is copied into `dist/` and served publicly on GitHub Pages. Do not leave private files or pasted form exports inside `public/`.

---

## Local Development

```bash
npm install      # or: bun install
npm run dev      # start local dev server on http://localhost:3000
npm run lint     # TypeScript typecheck (tsc --noEmit)
npm run build    # production build to dist/
npm run preview  # preview the production build locally
```

---

## License

This project is licensed under the **PolyForm Noncommercial License 1.0.0** (`PolyForm-Noncommercial-1.0.0`). See [`LICENSE`](./LICENSE) and the official license text at <https://polyformproject.org/licenses/noncommercial/1.0.0/>.
