# CUONG — Cyberpunk GitHub Profile

The Moon ASCII banner and soundtrack link are preserved.

## Preview and edit

Open `preview.html` to see both themes and the animated cards. For local development, run these commands from this folder with Node 22 or newer:

```powershell
npm ci
npm run fetch
npm run render
npm run check
npm run preview
```

Open http://127.0.0.1:4173/. Set GITHUB_TOKEN only in your own environment when fetching real data locally. Without a token the fetch exits successfully and the stats, languages and streak cards display marked sample data. GitHub Actions uses the built-in token. Instagram and LinkedIn remain unconfigured until their URLs are supplied.

Edit `profile/config.json` for your name, profile, contacts, projects, tools, avatar crop and colors. Do not hand-edit generated cards or README. The committed avatar snapshot is the public GitHub avatar and will be refreshed by the workflow when available.

## Install in your profile repository

Copy README.md, package.json, package-lock.json, .gitignore, profile/ and .github/workflows/profile-cards.yml to the existing repository. Preserve its .git directory and moon_banner.gif. Do not copy node_modules or profile/data. Review the changes before committing and pushing yourself. The daily workflow fetches, renders, checks and commits updated cards only when there are changes.

The stats use a rolling 365-day contribution window for commits, PRs and issues; stars and repos are public owned repository totals. The language grid uses byte shares of public non-fork repos, rounded to 100 cells. Streaks are consecutive active days within the displayed contribution window.

Dependencies: sharp 0.34.5, simple-icons 16.37.0, subset-font 2.9.0. JetBrains Mono is distributed under the included SIL OFL. SVGs embed card-specific WOFF subsets and CSS motion with reduced-motion support.

Local test environment: npm registry DNS was unavailable. The pre-rendered SVGs were generated using existing sharp 0.34.5, exact Simple Icons paths retrieved from the pinned version, and FontTools for WOFF subsetting. The normal generator imports the pinned npm packages. Run npm ci and npm run render with internet access to exercise the exact production dependency chain.
