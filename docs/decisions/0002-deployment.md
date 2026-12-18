# 0002: Automatic deployment and version tracking

- Status: accepted
- Date: 2026-12-18
- Issue: #59

## Context

Abondance runs on a home server behind a private network that accepts no inbound connections from the Internet. GitHub Actions cannot SSH into the server or push updates directly, yet every merge to `master` should go live within minutes, with a clear history of what was deployed, when, and a reliable way to roll back.

The repository is public, and self-hosters who install Abondance should remain free to update manually without adopting our deployment automation.

## Decision

Deployment is split into two decoupled halves — **promotion in GitHub** and a **pull-based agent on the server** — linked only by an immutable image digest under a `production` tag on GHCR.

1. **Promotion by tag (`.github/workflows/deploy.yml`).** CI builds and attests immutable `sha-<commit>` images for both `abondance` and `abondance-backup` (#6). When CI succeeds on `master` (or when `Deploy` is run manually with a chosen version or older commit for rollback), `scripts/promote-tag.sh` copies the exact OCI manifest index bytes to the `production` tag on both repositories, preserving the digest so attestations stay valid.
2. **Pull-based update agent (`deploy/agent/abondance-deploy`).** A small optional systemd-managed agent runs on the server and watches `production`:
   - **Instant wake-up without exposure.** `Deploy` posts a plain wake-up message to an `ntfy` topic; `abondance-deploy-watch.service` listens over an outgoing connection. The message only triggers a check: the agent never trusts the message payload and always reads GHCR directly. A 15-minute `systemd` timer (`abondance-deploy.timer`) covers missed wake-ups.
   - **Cryptographic verification before use.** Before pulling or restarting anything, the agent verifies the GitHub artifact attestation (`gh attestation verify`) for both the `web` and `backup` digests, enforcing the repository, `.github/workflows/ci.yml` signer workflow, and `refs/heads/master` source ref.
   - **TOCTOU-free pinning and safe rollback.** Before updating, the agent takes a full backup (`docker compose exec -T backup backup`), pulls the exact verified `@sha256:` digests, writes them into `compose.override.yaml`, and starts with `docker compose up -d --wait --pull never`. It then checks `/api/health` for `status=ok`, `database=ok`, and the expected `version` and `commit`. If anything fails, it restores the previous `compose.override.yaml` and the pre-update backup archive, records the failed digest pair so the 15-minute timer does not loop, and alerts.
3. **Traceability.** The agent reports every deployment to the GitHub Deployments API (`production` environment: `in_progress`, then `success` or `failure`) using a fine-grained PAT scoped only to this repository's deployments. It also sends a notification (on a separate `ntfy` topic) with the version and a link to the GitHub compare view. The app itself displays the running version, short commit, and build date in Settings under "About".

## Alternatives considered

- **Self-hosted GitHub Actions runner on the home server:** Rejected. Because the repository is public and hosted on a personal account, a runner cannot be restricted to a single workflow; a pull request from a fork could modify a workflow to execute arbitrary code inside the home network.
- **Exposing SSH or a webhook on the home server:** Rejected. Opening inbound ports or a public tunnel increases the attack surface unnecessarily when an outgoing pull + `ntfy` stream already gives sub-minute latency.
- **Watchtower / Diun:** Rejected. Generic auto-updaters do not verify Sigstore/GitHub artifact attestations, do not coordinate pre-update backups and database rollbacks, and do not report deployment statuses to GitHub.
- **Moving `main` directly instead of a `production` tag:** Rejected. Separating `main` (latest CI build) from `production` (promoted release) lets manual `Deploy` runs roll back to an older `sha-<commit>` cleanly without reverting git history.

## Consequences

- Merging to `master` updates the live server automatically within minutes after CI finishes, with zero inbound ports opened.
- Rolling back is either automatic (on a failed health or version check, including database restore) or one click in GitHub Actions (`Deploy` → `version: sha-<older>`).
- The `production` environment in GitHub shows the currently running commit and full deployment history, matching Settings → About.
- Regular self-hosters can ignore `deploy/agent/` completely and keep updating by hand with `docker compose pull && docker compose up -d --wait`.
