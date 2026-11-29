# TrustGate web UI

The Next.js app for TrustGate: the landing film, the incident inbox and the investigation page
(the React Three Fiber line-up, the search grid, the approval card and the Evidence drawer).

Setup, configuration and the full project description are in the [root README](../README.md).

```bash
npm ci
npm run dev        # http://localhost:3000, talks to the API at NEXT_PUBLIC_API_URL
npm run lint
npm run build      # production build; `npx next start` serves it
```

The API URL is read at build time (`NEXT_PUBLIC_API_URL`, default `http://localhost:8000`). With
the API in mock mode (`MOCK=1`) the UI shows fixture data plus the recorded runs in
`bench/exports/`.
