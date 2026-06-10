# Shadow Logic / 隐线 Open

Shadow Logic / 隐线 Open is a Next.js app for evidence-first self-reflection and relationship-material analysis. It can accept text, chat screenshots, and audio material, then generate structured reports, conversation evidence, and follow-up chat responses.

This open repository is a runnable app snapshot. It is separated from the private production repository and does not include private deployment state, local secrets, generated reports, user uploads, or internal workspace artifacts.

> Shadow Logic is not a medical, psychological, legal, or crisis-intervention product. Generated output should be treated as AI-assisted reflection based on submitted material, not professional diagnosis or advice.

## Features

- Self-analysis flow with scenario questions and text/audio answers.
- Relationship-material analysis from screenshots, text, audio, or mixed material.
- OCR/audio material preparation pipeline.
- Multi-agent report generation.
- Conversation evidence layer with per-message interaction readings.
- Async report queue backed by Supabase.
- Account-based report history.
- Report chatbot.
- Admin and ops endpoints for basic monitoring.

## Tech Stack

- Next.js App Router
- React
- TypeScript
- Supabase Auth, Postgres, and Storage
- Vercel-compatible deployment
- Multi-provider model layer for text, OCR, transcription, and audio-aware analysis

## Quick Start

```bash
npm install
cp .env.example .env.local
npm run dev -- --hostname 0.0.0.0 --port 3000
```

Open:

```text
http://localhost:3000
```

## Environment Variables

Copy `.env.example` to `.env.local` and fill in the providers you want to use.

Minimum useful local setup:

```bash
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Text / agent reasoning
DEEPSEEK_API_KEY=

# Direct OCR and audio-capable model provider
MIMO_API_KEY=

# Transcription and backup vision / reasoning provider
SILICONFLOW_API_KEY=

# Supabase
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=
DIRECT_URL=
SUPABASE_STORAGE_BUCKET=materials

# Queue and cron
ANALYSIS_MAX_CONCURRENT_JOBS=1
ANALYSIS_QUEUE_MAX_ATTEMPTS=2
CRON_SECRET=

# Optional email provider
RESEND_API_KEY=
EMAIL_FROM=
```

Never commit `.env.local` or real user material.

## Database Setup

Create a Supabase project and apply the SQL migrations in:

```text
supabase/migrations/
```

The migrations create report history, auth-gate tables, async jobs, analytics, feedback, ops events, and cleanup markers.

## Common Commands

```bash
# Development
npm run dev -- --hostname 0.0.0.0 --port 3000

# Type-check
npx tsc --noEmit --incremental false

# Production build
npm run build

# Runtime environment check
npm run check:runtime

# Create an invite code when Supabase service credentials are configured
npm run invite:create -- --max-uses=1 --label=local-test
```

## Project Structure

```text
src/app/                # Next.js pages and API routes
src/components/         # UI components
src/hooks/              # Client flow/state hooks
src/lib/                # AI providers, agent swarm, shared utilities
src/services/           # Business services and orchestration
src/types/              # Shared TypeScript types
supabase/migrations/    # Database migrations
scripts/                # Local utility scripts
```

## API Notes

The app includes internal API routes under `src/app/api/`, including:

- `/api/analyze`
- `/api/analyze-audio`
- `/api/analyze-relationship`
- `/api/analyze-relationship/jobs/:jobId`
- `/api/report-chat`
- `/api/history`
- `/api/ops/*`
- `/api/jobs/*`

These routes were built for the web app first. If you want to expose Shadow Logic as an external service, add a dedicated API-key layer, rate limits, and a sanitized response contract.

## Deployment

The project is designed to deploy cleanly on Vercel.

1. Create a Supabase project.
2. Apply migrations from `supabase/migrations/`.
3. Configure required environment variables.
4. Set `NEXT_PUBLIC_APP_URL` to your production domain.
5. Run:

```bash
npm run check:runtime
npm run build
```

6. Deploy with Vercel or another Next.js-compatible host.

## Security and Privacy

Shadow Logic may process private screenshots, chat transcripts, voice recordings, and generated reports. Production deployments must review privacy policy, retention rules, storage cleanup, account deletion, and jurisdiction-specific compliance before accepting users.

Read [SECURITY.md](SECURITY.md) before deploying or accepting contributions.

## License

This open snapshot is released under the GNU Affero General Public License v3.0. See [LICENSE](LICENSE).

If you need a commercial license or a different reuse model, contact the maintainer.
