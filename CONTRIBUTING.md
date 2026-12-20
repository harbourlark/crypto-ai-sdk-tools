# Contributing

Contributions that improve reliability, exchange coverage, TypeScript types, or Vercel AI SDK ergonomics are welcome.

## Local development

```bash
npm install
npm run typecheck
npm run build
npm run smoke
```

## Guidelines

- Keep all exchange transport inside the typed Siebly SDKs (no hardcoded exchange URLs or raw `fetch` calls).
- Maintain strict TypeScript (`tsc --noEmit`) with zero `any` escapes.
- Keep the default exported toolset read-only and runnable with zero API keys.
