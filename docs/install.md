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

| Setting             | Default        | Meaning                                                                                               |
| ------------------- | -------------- | ----------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD` | none, required | Database password. Letters and digits only.                                                           |
| `AUTH_SECRET`       | auto-generated | Optional session signing secret (32+ chars). Stored in `/data/.auth-secret` when unset.               |
| `APP_URL`           | auto-detected  | Optional public URL (`https://…`). Used to mark session cookies `Secure` when no proxy header is set. |
| `ABONDANCE_TAG`     | `main`         | Image version: `main` follows the latest build, `sha-<commit>` pins one.                              |
| `ABONDANCE_ADDRESS` | `127.0.0.1`    | Where the app listens. `0.0.0.0` makes it reachable from other machines.                              |
| `ABONDANCE_PORT`    | `3000`         | Port of the app on the server.                                                                        |
| `BACKUP_SCHEDULE`   | `30 3 * * *`   | When to back up, in cron format.                                                                      |
| `BACKUP_KEEP_DAYS`  | `14`           | How long to keep backups.                                                                             |
| `BACKUP_DIR`        | `./backups`    | Where backups are written on the server.                                                              |
| `TZ`                | `Europe/Paris` | Time zone of the backup schedule.                                                                     |

### Photos in S3-compatible storage

Photos are kept in the `files` volume, which the backups cover. To keep them in an S3-compatible service instead, create a private bucket and set:

| Setting                | Default     | Meaning                                                   |
| ---------------------- | ----------- | --------------------------------------------------------- |
| `S3_ENDPOINT`          | none        | Address of the service, such as `https://s3.example.com`. |
| `S3_BUCKET`            | none        | Name of the bucket.                                       |
| `S3_REGION`            | `us-east-1` | Region, if the service has several.                       |
| `S3_ACCESS_KEY_ID`     | none        | Key allowed to read, write, delete and list the bucket.   |
| `S3_SECRET_ACCESS_KEY` | none        | Its secret.                                               |

**The backups below do not cover the bucket**: protect it with the tools of your service. To move existing photos, copy the `photos` folder of the volume to the top of the bucket, then restart.

Household settings, such as the country and currency, are changed in the app, in Settings.

### AI

AI is optional, and is set up in the app: **Settings → Artificial intelligence**. Add a service, choose a model for each task, then use "Test": it sends a sample and checks the answer.

- **Google Gemini**: create a key in [Google AI Studio](https://aistudio.google.com/apikey). Some projects have no free tier: Google then asks you to set up billing. Recipe photos and the products to compare are sent to Google, under its terms.
- **A local model**, with [Ollama](https://ollama.com) for example: nothing leaves your network. The address is the one the `web` and `worker` containers can reach, such as `http://192.168.1.10:11434/v1`, not `localhost`. Reading recipes needs a model that accepts images.
- **Any other service** with an OpenAI-compatible interface that supports images and structured output (`json_schema`).

A recipe can also be imported from a PDF. The browser turns its pages into images, so any model that reads photos can read it.

Reading a recipe takes a few seconds with Gemini, and can take minutes with a local model or a busy service. The `worker` does it in the background, one recipe at a time. Its log says what went wrong: `docker compose logs worker`.

The key is encrypted in the database with the server's secret (`AUTH_SECRET`, or `/data/.auth-secret`). If that secret changes, enter the key again. A backup archive holds both the database and `/data`, so anyone who has one can read the key.

## Reverse proxy and HTTPS

Put Abondance behind the reverse proxy you already use. With [Caddy](https://caddyserver.com) on the same server:

```caddyfile
abondance.example.com {
	reverse_proxy 127.0.0.1:3000
}
```

If the proxy runs on another machine, set `ABONDANCE_ADDRESS=0.0.0.0`, and allow only the proxy to reach the port with the server's firewall.

HTTPS is also what lets the app be installed on a phone, with "Add to home screen", and the shopping list open without a network. Over plain HTTP, browsers refuse both.

## Update

```bash
docker compose pull
docker compose up -d --wait
```

Migrations run at startup. With `ABONDANCE_TAG=sha-<commit>`, change the tag first. Every published image is listed on the [package page](https://github.com/ThomasRbn/Abondance/pkgs/container/abondance).

For automatic updates with attestation verification, health checks, rollback and GitHub Deployments tracking, see [automatic deployment](deploy.md).

To check that an image was built from this repository:

```bash
gh attestation verify oci://ghcr.io/thomasrbn/abondance:main --repo ThomasRbn/Abondance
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

A restore replaces the database and the app files with those of an archive. To restore on a new server, install Abondance first, then copy the archive into its `BACKUP_DIR`.

```bash
docker compose stop web worker
docker compose exec backup restore /backups/abondance-20261218-033000.tar
docker compose up -d --wait
```

The restore refuses to run while the app is connected to the database. It reads the whole archive and restores the database aside first, so a damaged archive changes nothing. When the app starts again, it applies any migrations that are newer than the backup.

It also compares the photos in the database with their files. If some do not match, its log says which: `docker compose logs web`.

## Uninstall

```bash
docker compose down     # stops and removes the containers, keeps the data
docker compose down -v  # also deletes the database and the app files
```

`down -v` keeps the archives in `BACKUP_DIR`.
