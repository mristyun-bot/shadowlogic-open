# Security Policy

## Sensitive Data

Shadow Logic / 隐线 can process private chat screenshots, text material, voice recordings, and generated reports. Treat all uploaded material and generated outputs as sensitive user data.

Do not commit:

- `.env`, `.env.local`, `.env*.local`
- Vercel local config
- Supabase service role keys
- database connection strings
- model-provider API keys
- real user screenshots, recordings, transcripts, or reports
- generated local artifacts that include private material

## Reporting a Vulnerability

If you discover a vulnerability, please do not open a public issue with exploit details.

Preferred process:

1. Contact the maintainer privately.
2. Include affected route, impact, reproduction steps, and suggested mitigation if available.
3. Allow reasonable time for a fix before public disclosure.

## Deployment Notes

Production deployments should configure:

- Supabase RLS policies
- server-only service role keys
- strong `CRON_SECRET`
- storage retention and cleanup
- rate limits for public-facing analysis routes
- private admin allowlist
- model-provider spending limits
- privacy policy and terms appropriate to the deployment region

Generated reports are not medical, psychological, legal, or emergency advice.
