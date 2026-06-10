# Contributing

Thanks for your interest in Shadow Logic / 隐线.

## Development Setup

```bash
npm install
cp .env.example .env.local
npm run dev -- --hostname 0.0.0.0 --port 3000
```

Open:

```text
http://localhost:3000
```

## Before Sending Changes

Run:

```bash
npx tsc --noEmit --incremental false
npm run build
```

If your change touches runtime configuration, also run:

```bash
npm run check:runtime
```

## Code Organization

- `src/app/api/**`: API/BFF routes. Keep routes thin.
- `src/services/**`: business logic, queues, report history, model usage, and orchestration.
- `src/lib/**`: shared utilities, model provider code, agent swarm contracts.
- `src/hooks/**`: client-side flow/state machines.
- `src/components/**`: presentation components.
- `supabase/migrations/**`: database schema changes.

## Contribution Rules

- Do not commit real user material.
- Do not commit API keys or local environment files.
- Do not expose internal model prompts, debug traces, or backend-only labels in user-facing UI.
- Keep user-facing report language evidence-based.
- Do not present generated reports as diagnosis, legal judgment, or crisis intervention.
- Keep large UI changes aligned with the existing design language.

## Useful Commands

```bash
# Type-check
npx tsc --noEmit --incremental false

# Build
npm run build

# Runtime configuration check
npm run check:runtime

# Create invite code when Supabase service credentials are configured
npm run invite:create -- --max-uses=1 --label=local-test
```
