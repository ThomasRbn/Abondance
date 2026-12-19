# Automatic deployment

Abondance can be updated by hand (`docker compose pull && docker compose up -d --wait`), or automatically with the optional pull-based deployment agent in [`deploy/agent/`](../deploy/agent/).

The server accepts no inbound connection from GitHub. Instead:

1. CI publishes immutable `sha-<commit>` images to GHCR with Sigstore/GitHub attestations.
2. The [`Deploy`](../.github/workflows/deploy.yml) workflow moves the `production` tag on `abondance`, `abondance-worker` and `abondance-backup` to that version (automatically after CI succeeds on `master`, or manually for a specific version or rollback) and sends a wake-up ping to `ntfy`.
3. The update agent on the server wakes up (or checks every 15 minutes), verifies the image attestations by digest, backs up the database and files, starts the verified digests, checks `/api/health` and the running commit, reports the result to GitHub's `production` environment, and sends a notification. If anything fails, it rolls back to the previous images and restores the backup.

See [ADR 0002](decisions/0002-deployment.md) for the rationale.

## Prerequisites on the server

The agent runs next to your existing `/opt/abondance` Docker Compose installation ([install guide](install.md)) and needs:

- `bash`, `curl`, `jq`, `flock` (`util-linux`), and Docker with the Compose plugin
- The GitHub CLI (`gh`, 2.49+ with `gh attestation verify`)

On Debian 13:

```bash
apt-get update && apt-get install -y jq curl gh
```

## 1. Create a scoped GitHub token

Create a **fine-grained personal access token** limited to **only this repository** (`ThomasRbn/Abondance`), with:

- **Deployments:** Read and write
- **Metadata:** Read-only (selected automatically)

No other permissions are needed. The agent uses this token both to report statuses to the GitHub `production` environment and to authenticate `gh attestation verify` against the GitHub API.

## 2. Optional: configure `ntfy` topics

For instant deployments (instead of waiting up to 15 minutes for the timer) and deployment notifications, pick **two distinct, unguessable topic URLs** (on `https://ntfy.sh` or your own `ntfy` server):

- **Wake-up topic (`NTFY_WAKE_URL`)** — machine-only. Add it as a repository secret `NTFY_WAKE_URL` (and optionally `NTFY_WAKE_TOKEN`) in GitHub Actions so the `Deploy` workflow can wake the agent up.
- **Notification topic (`NTFY_NOTIFY_URL`)** — subscribe to this one on your phone. Keeping it separate from the wake-up topic ensures human notifications never wake the agent in a loop.

The wake-up message carries no authority: even if someone posted to the wake-up topic, the agent only checks GHCR and refuses any image whose attestation does not match `ThomasRbn/Abondance/.github/workflows/ci.yml` on `refs/heads/master`.

## 3. Install the agent on the server

```bash
install -d -m 0700 /etc/abondance /var/lib/abondance-deploy

curl -fsSL -o /usr/local/bin/abondance-deploy \
  https://raw.githubusercontent.com/ThomasRbn/Abondance/master/deploy/agent/abondance-deploy
chmod 0755 /usr/local/bin/abondance-deploy

curl -fsSL -o /etc/abondance/deploy.env \
  https://raw.githubusercontent.com/ThomasRbn/Abondance/master/deploy/agent/agent.env.example
chmod 0600 /etc/abondance/deploy.env

for unit in abondance-deploy.service abondance-deploy.timer abondance-deploy-watch.service; do
  curl -fsSL -o "/etc/systemd/system/${unit}" \
    "https://raw.githubusercontent.com/ThomasRbn/Abondance/master/deploy/agent/${unit}"
done
```

Edit `/etc/abondance/deploy.env` and fill in `GITHUB_TOKEN`, `APP_URL` (for example `https://abondance.example.com`), and optionally `NTFY_WAKE_URL` / `NTFY_NOTIFY_URL`.

Enable the periodic check:

```bash
systemctl daemon-reload
systemctl enable --now abondance-deploy.timer
```

If you configured `NTFY_WAKE_URL`, also enable the instant wake-up watcher:

```bash
systemctl enable --now abondance-deploy-watch.service
```

Run one check by hand to verify:

```bash
abondance-deploy check
```

Logs:

```bash
journalctl -u abondance-deploy -u abondance-deploy-watch -f
```

## Updating the agent

The agent does not update itself. Download it again when a release needs it:

```bash
curl -fsSL -o /usr/local/bin/abondance-deploy.new \
  https://raw.githubusercontent.com/ThomasRbn/Abondance/master/deploy/agent/abondance-deploy
chmod 0755 /usr/local/bin/abondance-deploy.new
mv /usr/local/bin/abondance-deploy.new /usr/local/bin/abondance-deploy
systemctl try-restart abondance-deploy-watch.service
```

To add the `worker` container to an older installation, update the agent **first**: an older one does not know its image. Then download the new Compose file and let the agent deploy:

```bash
cd /opt/abondance
cp compose.yaml compose.yaml.old
curl -fsSLO https://raw.githubusercontent.com/ThomasRbn/Abondance/master/deploy/compose.yaml
abondance-deploy check
```

The agent leaves the worker alone as long as `compose.yaml` has none.

## Deploying or rolling back to a specific version

1. Open **Actions → Deploy → Run workflow** on GitHub.
2. Enter the target tag (for example `sha-59d7099`) or commit SHA, and run.
3. The workflow moves the `production` tag on every image and wakes the agent up.

Versions from before the `worker` image cannot be promoted: the workflow fails and changes nothing. Going that far back is done by hand, with the `compose.yaml` of that version.

The agent detects that the `production` digests changed, verifies the older version's attestations, takes a safety backup, and switches to it.

If a release failed its health check and was rolled back automatically, the agent records its digests in `/var/lib/abondance-deploy/failed.json` so the 15-minute timer does not retry it in a loop. An attestation check that fails, for example because GitHub is unreachable, changes nothing on the server: the agent reports it once, then checks again every time it runs. Promote a newer fix (or run `abondance-deploy check --force` after fixing an external issue) to deploy again.

## Rolling back by hand on the server

If the agent itself is unavailable or a rollback needs manual intervention:

```bash
cd /opt/abondance
cp /var/lib/abondance-deploy/compose.override.prev.yaml compose.override.yaml
docker compose stop web worker
docker compose up -d --wait --pull never db backup
# Pick the pre-update archive from /opt/abondance/backups/
ls -lt backups/
docker compose exec backup restore /backups/abondance-YYYYMMDD-HHMMSS.tar
docker compose up -d --wait --pull never
curl http://127.0.0.1:3000/api/health
```
