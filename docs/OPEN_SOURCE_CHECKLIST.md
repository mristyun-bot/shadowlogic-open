# Open Source Release Checklist

This checklist is for preparing this Shadow Logic / 隐线 open snapshot before publishing or updating the public GitHub repository.

## 1. Decide the Release Shape

Recommended release shape:

- Public repository: runnable app code, migrations, public setup docs, sanitized environment examples.
- Private repository or private docs: internal strategy, sensitive product progress, proprietary theory drafts, real test material, production incident notes, paid model credentials, and production admin details.

The private production repository contains both app code and internal product documents. This public snapshot should stay focused on the runnable app.

## 2. Choose a License

Pick one before public release.

| License | Good for | Tradeoff |
| --- | --- | --- |
| MIT | Maximum adoption and simple reuse | Others can reuse commercially with few obligations |
| Apache-2.0 | Similar to MIT plus patent grant | Still permissive for commercial reuse |
| AGPL-3.0 | Keeps SaaS modifications open | More restrictive; some companies avoid it |
| Source-available / custom | Lets people read code while preserving commercial control | Not OSI open source unless the license qualifies |

Suggested default if the goal is broad developer adoption: **Apache-2.0**.

Suggested default if the goal is “people can learn from it, but SaaS clones must share changes”: **AGPL-3.0**.

## 3. Remove or Split Internal Material

Review these before public release:

- private product progress documents
- private launch and incident documents
- private theory drafts
- private cost and usage documents
- archived samples
- generated prototypes
- local design/video artifacts
- any PDFs, screenshots, recordings, generated reports, or real sample material

If these are part of the open-source story, keep them only after deliberately deciding that the theory, prompts, and planning documents may be public.

## 4. Secret and Privacy Review

Before making public:

```bash
git status --short
git ls-files | rg '(^|/)\\.env|(^|/)\\.vercel|secret|credential|service_role|\\.pdf$|\\.mp4$|\\.mov$|\\.wav$|\\.m4a$'
find . -maxdepth 4 -type f \
  -not -path './node_modules/*' \
  -not -path './.next/*' \
  -print0 | xargs -0 rg -n 'sk-[A-Za-z0-9_-]{20,}|SUPABASE_SERVICE_ROLE_KEY=.+|DATABASE_URL=.+|DIRECT_URL=.+|RESEND_API_KEY=.+|CRON_SECRET=.+|API_KEY=.+'
```

Also review Git history. If a secret was ever committed, rotate it even if the current file is clean.

## 5. Git Hygiene

Required before public release:

- Commit or discard unrelated local changes deliberately.
- Remove local-only generated directories from Git tracking and `.gitignore` gaps.
- Ensure `.env.local`, `.vercel/`, `.next/`, Supabase temp files, user uploads, generated reports, screenshots, and recordings are ignored.
- Keep this public repository root-level as the app.

## 6. Documentation Review

Public docs should include:

- What the project does.
- What it is not for.
- Local setup.
- Required environment variables.
- Supabase setup and migrations.
- Model-provider setup.
- How to run, build, and deploy.
- Data/privacy warning for user-submitted material.
- License and contribution rules.

## 7. Public GitHub Settings

Before switching visibility:

- Add `README.md`.
- Add `LICENSE`.
- Add `SECURITY.md`.
- Add `CONTRIBUTING.md`.
- Enable secret scanning if available.
- Enable Dependabot or dependency alerts.
- Decide whether issues/discussions are open.
- Protect `main` if accepting contributions.

## 8. Suggested Release Flow

1. Create a clean `public-release` branch.
2. Move or remove private-only docs.
3. Add license.
4. Run secret scan.
5. Run:

```bash
npm install
npx tsc --noEmit --incremental false
npm run build
```

6. Push `public-release`.
7. Review the GitHub page as a stranger.
8. Only then change repository visibility to public.
