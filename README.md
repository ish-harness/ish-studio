# ISh Studio

ISh Studio is a standalone React web interface for the `ish-server` Control Plane. It can run locally through Vite or be built as a static application and deployed separately.

## Development

```sh
npm ci
ISH_SERVER_URL=http://127.0.0.1:8080 npm run dev
```

The Vite development and preview servers proxy `/api` to `ISH_SERVER_URL` (default `http://127.0.0.1:8080`). For a static deployment, set `VITE_ISH_SERVER_URL` to the reachable `ish-server` origin before building. Configure the server's CORS policy to allow the deployed Studio origin.

## Build

```sh
npm ci
npm run build
```

The build writes the deployable site to `dist/`.
