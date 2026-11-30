# Deployment

## Running a build

```sh
bun run build                 # dist/cena.js + dist/cena.js.map + dist/bun-version
scp dist/cena.js* server:/opt/cena/
bun run hash-password         # prompts twice, prints an argon2id hash
PORT=8000 CENA_DB=/var/lib/cena/cena.sqlite CENA_THUMBNAIL_DIR=/var/lib/cena/thumbnails \
  CENA_PASSWORD_HASH='<hash>' bun /opt/cena/cena.js
```

The target needs only Bun 1.4 or newer. The build carries the frontend and the migrations; migrations apply on start, and `CENA_DEV`
is ignored. The database file (`CENA_DB`) and the thumbnail directory (`CENA_THUMBNAIL_DIR`), and their parents, are created on
the first start; left unset, they land in `data/` under the working directory. An existing `data.db` of the old Prandium opens as it is:
its `PRAGMA user_version` is adopted into the migration ledger (see "Migrations" in `docs/backend.md`). A leftover `settings.json` beside
the database is ignored with a warning; its keys became `CENA_IMPORT_CONCURRENCY`, `CENA_USER_AGENT`, a fixed page size of 24, and
an always-on history entry for the first rating.

| Variable                  | Default                 | Meaning                                            |
| ------------------------- | ----------------------- | -------------------------------------------------- |
| `PORT`                    | `8000`                  | Port to listen on                                  |
| `HOST`                    | `127.0.0.1`             | Address to listen on                               |
| `CENA_DB`                 | `data/cena.sqlite`      | The SQLite database file                           |
| `CENA_THUMBNAIL_DIR`      | `data/thumbnails`       | Holds the thumbnail images                         |
| `CENA_PASSWORD_HASH`      | unset (no login)        | Hash from `bun run hash-password`                  |
| `CENA_DEV`                | unset                   | `1` turns on hot reload (source checkout only)     |
| `CENA_IMPORT_CONCURRENCY` | the number of CPU cores | Recipes imported at once, 1 to the number of cores |
| `CENA_USER_AGENT`         | a Firefox 86 user agent | Sent when importing pages and images               |

An invalid value stops the start with a message naming the variable.

## Authentication

Cena is open to anyone who reaches it until a password is set. To turn the login on:

1. Run `bun run hash-password` on any machine with the checkout. It prompts for the password (input hidden) and prints an argon2id hash.
2. Set that hash as `CENA_PASSWORD_HASH` in the server's environment and restart it. A value that is not an argon2 or bcrypt hash is
   refused at startup.
3. Serve Cena over HTTPS through a reverse proxy: the session cookie `cena_session` is `Secure`, so a browser sends it only over
   HTTPS (and to `localhost`).

The cookie is signed with the hash itself, so changing the password logs out every browser. `/api/health` reports `"auth": true` once the
login is on. Thumbnails are behind the login like the API; they load with the same cookie.

### Reverse proxy

The HTTPS reverse proxy must connect over loopback and append the client's address to `X-Forwarded-For` (nginx:
`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`; Caddy does it on its own). The login throttle keys on the last entry, and
trusts the header only from `127.0.0.1` or `::1`; without it, every client shares one throttle. Cena sends its own
`Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options` and `Referrer-Policy`; the proxy adds `Strict-Transport-Security`.
A thumbnail upload is up to 10 MiB, so allow that body size (nginx: `client_max_body_size 11m;`).

Cena serves everything itself now, `/thumbnails/*` included. The old nginx `location` blocks for `/assets`, `/sw.js`, `/thumbnails` and
`/favicon.ico`, and its `auth_basic`, can go; a single `location / { proxy_pass http://127.0.0.1:8000/; }` remains.

## CI

Every push to `main` and every pull request runs `.github/workflows/ci.yml`. The `check` job runs format, lint, typecheck, tests and the
build on GitHub. On `main` it uploads `dist/` as the artifact `cena` and the `image` job publishes it as a container image, unless the push
changed nothing the build reads: `src/` other than `*.test.ts`, `package.json`, `bun.lock`, `bunfig.toml`, `tsconfig.json` or
`.bun-version`. A push whose previous head is unknown, such as a force push, and a manual run (_Actions → CI → Run workflow_) always
publish. Actions are pinned to commit SHAs, and CI's Bun comes from `.bun-version`.

## Container image

Each publishing push to `main` produces `ghcr.io/dhardtke/cena:<version>`, `:<sha>` and `:latest`. `<version>` is the UTC
build date and the workflow's run number, such as `2026.11.28.42`: it only ever grows, so Renovate in the server repository can tell a
newer image from an older one. It is separated by dots only, because Renovate treats anything after a `-` as a variant name and never
updates across variants. The `image` job copies the `check` job's `cena.js` onto `oven/bun:<version>-distroless` (`deploy/Dockerfile`),
with the Bun version taken from the build's `bun-version`. Nothing is compiled again, and the image has no shell or package manager. It
runs as uid 65532 and keeps the database at `/data/cena.sqlite` and the thumbnails in `/data/thumbnails`, so mount a directory that uid
can write. On NixOS:

```nix
virtualisation.oci-containers.containers.cena = {
  image = "ghcr.io/dhardtke/cena:<version>@sha256:<digest>";
  volumes = [ "/var/lib/cena:/data" ];             # chown 65532:65532
  environment.PORT = "8000";
  environmentFiles = [ "/run/secrets/cena-env" ];  # CENA_PASSWORD_HASH=<hash>, unquoted
  extraOptions = [ "--network=host" ];
};
```

Use host networking: the login throttle trusts `X-Forwarded-For` only from loopback (see "Reverse proxy" above), and behind a bridge
network the proxy connects from the bridge's address instead. `HOST` keeps its default `127.0.0.1`, so only the proxy reaches Cena.
Podman passes an environment file through literally, so the hash takes no quotes.
