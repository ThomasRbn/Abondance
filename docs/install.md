# Installing Abondance

Abondance runs on any server with Docker: a home server, a virtual machine or a rented one. It takes four containers:

| Container | Role                                                 |
| --------- | ---------------------------------------------------- |
| `web`     | The app                                              |
| `worker`  | Long tasks in the background, such as reading photos |
| `db`      | PostgreSQL                                           |
| `backup`  | Backs up the database and the app files every night  |

Sign-in is built in: on the first visit, Abondance prompts you to create the first household account, and you can add more members afterwards in Settings. Keep it behind HTTPS (and a private network or VPN if you prefer).

## Requirements

- Docker Engine with the Compose plugin
- 1 GB of RAM and a few GB of disk to start with
- An `amd64` or `arm64` server, such as a Raspberry Pi 4 or 5 with a 64-bit system

## Install

1. Create a folder, and download the Compose file and the settings template into it:

   ```bash
   mkdir abondance && cd abondance
   curl -fsSLO https://raw.githubusercontent.com/ThomasRbn/Abondance/master/deploy/compose.yaml
   curl -fsSL -o .env https://raw.githubusercontent.com/ThomasRbn/Abondance/master/deploy/.env.example
   ```

2. Set a database password in `.env`:

   ```bash
   sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 32)/" .env
   ```

3. Start Abondance:

   ```bash
   docker compose up -d --wait
   ```

   The app applies its database migrations at startup, then listens on `http://127.0.0.1:3000`.

4. Check it is running:

   ```bash
   curl http://127.0.0.1:3000/api/health
   ```

   The answer gives the database state and the running version.

The containers restart on their own after a crash or a server reboot, as long as Docker itself starts at boot (`systemctl enable docker` on most Linux systems).

## Settings

All settings are in `.env`. Restart after a change: `docker compose up -d`.

| Setting             | Default        | Meaning                                                                                                       |
| ------------------- | -------------- | ------------------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD` | none, required | Database password. Letters and digits only.                                                                   |
| `AUTH_SECRET`       | auto-generated | Optional session signing and AI key encryption secret (32+ chars). Stored in `/data/.auth-secret` when unset. |
| `APP_URL`           | auto-detected  | Optional public URL (`https://…`). Used to mark session cookies `Secure` when no proxy header is set.         |
| `ABONDANCE_TAG`     | `main`         | Image version: `main` follows the latest build, `sha-<commit>` pins one.                                      |
| `ABONDANCE_ADDRESS` | `127.0.0.1`    | Where the app listens. `0.0.0.0` makes it reachable from other machines.                                      |
| `ABONDANCE_PORT`    | `3000`         | Port of the app on the server.                                                                                |
| `BACKUP_SCHEDULE`   | `30 3 * * *`   | When to back up, in cron format.                                                                              |
| `BACKUP_KEEP_DAYS`  | `14`           | How long to keep backups.                                                                                     |
| `BACKUP_DIR`        | `./backups`    | Where backups are written on the server.                                                                      |
| `TZ`                | `Europe/Paris` | Time zone of the backup schedule.                                                                             |

### Photos in S3-compatible storage

Photos are kept in the `files` volume, which the backups cover. To keep them in an S3-compatible service instead, create a private bucket and set:

| Setting                | Default     | Meaning                                                   |
| ---------------------- | ----------- | --------------------------------------------------------- |
| `S3_ENDPOINT`          | none        | Address of the service, such as `https://s3.example.com`. |
| `S3_BUCKET`            | none        | Name of the bucket.                                       |
| `S3_REGION`            | `us-east-1` | Region, if the service has several.                       |
| `S3_ACCESS_KEY_ID`     | none        | Key allowed to read, write, delete and list the bucket.   |
| `S3_SECRET_ACCESS_KEY` | none        | Its secret.                                               |

If you set any `S3_*` variable, all four required ones (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) must be set, or the app refuses to start.

**The backups below do not cover the bucket**: protect it with the tools of your service. The `files` volume is still used for `/data/.auth-secret` unless `AUTH_SECRET` is set in `.env`. To move existing photos, copy the `photos` folder of the volume to the top of the bucket, then restart.

Household settings, such as the country and currency, are changed in the app, in Settings.

### AI (optional)

AI is optional, and is set up in the app: **Settings → Artificial intelligence**. Add a service, assign a model (and an optional fallback model) to a task, save, then use **Test** — it sends a sample to each configured model and checks the answer.

Two tasks can be configured: **Read a recipe from photos** (requires a model that accepts images and structured output) and **Choose between products** (text-only structured output; reserved for future automatic cart filling — see [online cart](online-cart.md)).

- **Google Gemini**: create a key in [Google AI Studio](https://aistudio.google.com/apikey). Selecting Google Gemini pre-fills its OpenAI-compatible address and suggests `gemini-3.5-flash-lite` with `gemini-3.1-flash-lite` as fallback. Some projects have no free tier: Google then asks you to set up billing. Recipe photos and the products to compare are sent to Google, under its terms.
- **A local model**, with [Ollama](https://ollama.com) for example: nothing leaves your network. Use an address that the `web` and `worker` containers can reach (such as `http://<host>:11434/v1`), not `localhost`. Reading recipes needs a model that accepts images.
- **Any other service** with an OpenAI-compatible `/chat/completions` interface supporting structured output (`json_schema`), and images for recipe reading. Redirects are not followed, so use the exact final base URL.

A recipe can also be imported from a PDF. The browser turns its pages into images, so any model that reads photos can read it.

Reading a recipe takes a few seconds with Gemini, and can take minutes with a local model or a busy service (requests time out after 3 minutes). The `worker` processes imports in the background, one recipe at a time, and automatically retries on rate limits or temporary outages (after 1, 5, 15, 30, then every 60 minutes). Its log says what went wrong: `docker compose logs worker`.

API keys are encrypted in the database with the server's secret (`AUTH_SECRET`, or `/data/.auth-secret`) and are never shown again. Changing a service's address requires entering its key again. If the server's secret changes, enter the key again. When using the auto-generated `/data/.auth-secret`, a backup archive holds both the database and `/data`, so anyone who has one can read the key.

### Barcode scanning and Open Food Facts

When you scan a barcode that the household has not scanned before (except store-internal codes starting with `2` or `02`), the `web` container looks it up over outgoing HTTPS at `https://world.openfoodfacts.org` (`/api/v3/product/<code>`). Only the barcode and an `Abondance/<version>` user agent are sent, capped at 15 requests per minute with a 5-second timeout. Found products are stored in PostgreSQL, so known barcodes need no internet access afterwards.

If your server has no outgoing access to `world.openfoodfacts.org` (or the service is unreachable), scanning still works: unknown barcodes are simply linked manually once, then remembered.

To use another Open Food Facts instance or mirror, set `OPEN_FOOD_FACTS_URL` (an `http://` or `https://` base URL) in `.env`.

## Reverse proxy and HTTPS

Put Abondance behind the reverse proxy you already use. With [Caddy](https://caddyserver.com) on the same server:

```caddyfile
abondance.example.com {
	reverse_proxy 127.0.0.1:3000
}
```

Caddy sends `X-Forwarded-Proto: https` automatically so session cookies are marked `Secure`. If your proxy does not send that header, set `APP_URL=https://abondance.example.com` in `.env`.

If the proxy runs on another machine, set `ABONDANCE_ADDRESS=0.0.0.0`, and allow only the proxy to reach the port with the server's firewall.

HTTPS is required for several features that browsers refuse over plain HTTP:

- **Camera barcode scanning**: browsers block camera access over plain HTTP (without HTTPS, barcodes must be typed manually).
- **Phone installation and offline shopping list**: "Add to home screen" and opening the shopping list without a network both require HTTPS.
- **One-tap copy** of [online-cart](online-cart.md) instructions (falls back to manual copy over plain HTTP).

## Update

Take a backup first if you want to be able to roll back cleanly, then pull and restart:

```bash
docker compose exec backup backup
docker compose pull
docker compose up -d --wait
```

Migrations run at startup on `web`, and `worker` waits for `web` to become healthy. Check `/api/health` or **Settings → About** to confirm the running version.

With `ABONDANCE_TAG=sha-<commit>`, update the tag in `.env` before pulling. Every published image is listed on the [package page](https://github.com/ThomasRbn/Abondance/pkgs/container/abondance) (`abondance`, `abondance-worker` and `abondance-backup` share the same tags). To roll back to an older tag whose schema differs, restore the pre-update backup (see [Restore](#restore)).

For automatic updates with attestation verification, health checks, rollback and GitHub Deployments tracking, see [automatic deployment](deploy.md).

To check that the images were built from this repository:

```bash
for image in abondance abondance-worker abondance-backup; do
  gh attestation verify "oci://ghcr.io/thomasrbn/${image}:main" --repo ThomasRbn/Abondance
done
```

### Adding the worker to an older installation

Installations from before the `worker` container keep working as they are: `web` then does its tasks too. To add it, download the new Compose file, then start it:

```bash
cp compose.yaml compose.yaml.old
curl -fsSLO https://raw.githubusercontent.com/ThomasRbn/Abondance/master/deploy/compose.yaml
docker compose pull
docker compose up -d --wait
```

With [automatic deployment](deploy.md), update the agent first.

## Backups

The `backup` container writes one archive per run to `BACKUP_DIR`, named `abondance-<date>-<time>.tar`, in UTC. Each archive contains:

- `database.dump`: the whole database, in PostgreSQL's custom format
- `files.tar`: the app files, such as photos
- `info.txt`: when the archive was made, and the PostgreSQL version

Archives can only be read by root, because they contain password hashes and the secret that signs sessions. Protect your copies too.

Archives older than `BACKUP_KEEP_DAYS` are removed. To back up right now:

```bash
docker compose exec backup backup
```

These archives sit on the same server as the app. Copy them elsewhere too, for example with your usual backup tool: a backup that dies with the server does not help.

Logs: `docker compose logs backup`.

## Restore

A restore replaces the database and the app files with those of an archive. To restore on a new server, install Abondance first (keeping the same `AUTH_SECRET` in `.env` if you set one, and the same `S3_*` settings if photos are in S3), then copy the archive into its `BACKUP_DIR`.

```bash
docker compose stop web worker
docker compose exec backup restore /backups/abondance-20261218-033000.tar
docker compose up -d --wait
```

`docker compose stop web worker` leaves `db` and `backup` running for the restore. The restore refuses to run while the app is connected to the database, and only one restore can run at a time. It reads the whole archive and restores the database and files aside first, so you need enough free disk space for a temporary copy, and a damaged archive or full disk changes nothing. If interrupted mid-switch, nothing is deleted and the script prints where the preserved database and files sit. When the app starts again, it applies any migrations that are newer than the backup.

It also compares the photos in the database with their files. If some do not match, its log says which: `docker compose logs web`. If `AUTH_SECRET` changed between the old and new servers, sessions sign out and saved AI keys must be entered again.

## Uninstall

```bash
docker compose down     # stops and removes the containers, keeps the data
docker compose down -v  # also deletes the database and the app files
```

`down -v` keeps the archives in `BACKUP_DIR`.
