# MD Studio

MD Studio is a browser-based Markdown reader and editor. Paste Markdown, open a file or folder, import a ZIP archive, or browse the Markdown files in a public GitHub repository.

![MD Studio previewing a Markdown handbook with a table of contents, a Mermaid diagram, and a checklist table](docs/md-studio-preview.jpg)

## What's new

- The home page has gently shifting gradients on the title and background, plus a randomized pattern of Markdown symbols that lift under the pointer.
- Mermaid arrows animate automatically in the reader. The shared **Start animations** and **Stop animations** control also applies to the home page, and MD Studio follows the system’s Reduce Motion preference.
- Pan, scroll to zoom, reset the view, and switch Mermaid layouts inline or in the expanded explorer. ER relationship labels are easier to read, and state diagrams have a transition table and connection highlighting. You can copy Mermaid source or download a static diagram image.
- Export editable Word files for Google Docs, ZIP packages for Notion, and searchable PDFs. Formatted exports pair static diagram images with their Mermaid source. Local file references stay readable and GitHub references link to the repository.
- Search the contents of imported files, resume reading where you left off, and select text to copy it, save a yellow highlight, or add a section comment to the Markdown.
- Refresh or save back to the same local file when your browser supports reusable file handles. The reader warns before a refresh discards edits and checks for external changes before saving.

You can also edit Markdown alongside a live preview, customize the theme, font, and reading width, and download HTML or Markdown.

Local documents are processed in your browser. Open a folder or ZIP to include images referenced by relative path. GitHub imports fetch public files directly from GitHub.

For individual files opened with a reusable browser file handle, **Refresh now** rereads the source and **Save to file** writes edits back to it. When those controls are unavailable, reopen the source to pick up external changes or download the edited Markdown to save a copy.

## Run locally

With Node.js and npm, run:

```sh
npm install --package-lock=false
npm run dev
```

To use the checked-in lockfile, run with [Bun 1.4.4](https://github.com/oven-sh/bun/releases/tag/bun-v1.4.4):

```sh
bun install --frozen-lockfile
bun run dev
```

Open [localhost:3000](http://localhost:3000). No API key or `.env` file is required.

## Deploy to Cloudflare Workers

Connect this repository in **Workers & Pages → your Worker → Settings → Build**.

Set the production branch to `main` so pushes to it automatically build and deploy the Worker.

| Setting | Value |
| --- | --- |
| Root directory | `/` |
| Build command | `bun run build` |
| Deploy command | `npx wrangler deploy` |
| Build variables | None required |

Vite builds the site into `dist/`. Wrangler serves that directory as static assets. The name in `wrangler.jsonc` defaults to `md-studio-v1`. If your Worker has a different name, use its dashboard name in that file.

If the build log still shows an older Bun version, set `BUN_VERSION` to `1.4.4` under **Settings → Build → Build Variables and Secrets**, then retry the build. [Cloudflare build image documentation](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/#overriding-default-versions)
