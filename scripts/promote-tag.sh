#!/usr/bin/env bash
# Copies an existing OCI manifest (or multi-arch image index) from one tag to
# another across one or more repositories, preserving the exact digest so
# image attestations stay valid.
#
# Usage: promote-tag.sh <source-tag> <target-tag> <repo> [<repo> ...]
# Environment:
#   REGISTRY_URL        (default: https://ghcr.io)
#   REGISTRY_TOKEN_URL  (default: https://ghcr.io/token)
#   REGISTRY_USER       (required)
#   REGISTRY_TOKEN      (required)
set -euo pipefail

if [ "$#" -lt 3 ]; then
  echo "Usage: $0 <source-tag> <target-tag> <repo> [<repo> ...]" >&2
  exit 1
fi

source_tag="$1"
target_tag="$2"
shift 2
repos=("$@")

registry_url="${REGISTRY_URL:-https://ghcr.io}"
registry_url="${registry_url%/}"
token_url="${REGISTRY_TOKEN_URL:-${registry_url}/token}"
registry_user="${REGISTRY_USER:?Set REGISTRY_USER}"
registry_token="${REGISTRY_TOKEN:?Set REGISTRY_TOKEN}"

tag_re='^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$'
repo_re='^[a-z0-9]+([._-][a-z0-9]+)*(/[a-z0-9]+([._-][a-z0-9]+)*)+$'

if [[ ! "$source_tag" =~ $tag_re ]]; then
  echo "Invalid source tag: $source_tag" >&2
  exit 1
fi
if [[ ! "$target_tag" =~ $tag_re ]]; then
  echo "Invalid target tag: $target_tag" >&2
  exit 1
fi
for repo in "${repos[@]}"; do
  if [[ ! "$repo" =~ $repo_re ]]; then
    echo "Invalid repository name: $repo" >&2
    exit 1
  fi
done

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print "sha256:" $1}'
  else
    shasum -a 256 "$1" | awk '{print "sha256:" $1}'
  fi
}

header_value() {
  local file="$1"
  local name="$2"
  awk -v k="$name" '
    BEGIN { k = tolower(k) }
    {
      sub(/\r$/, "")
      idx = index($0, ":")
      if (idx > 0) {
        h = tolower(substr($0, 1, idx - 1))
        if (h == k) {
          v = substr($0, idx + 1)
          sub(/^[ \t]+/, "", v)
          val = v
        }
      }
    }
    END { print val }
  ' "$file"
}

escape_curl() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  printf '%s' "$s"
}

get_bearer_token() {
  local repo="$1"
  local auth_cfg="$work/basic.cfg"
  # Pass credentials via config file (mode 600) so they never appear in ps.
  (
    umask 077
    printf 'user = "%s:%s"\n' \
      "$(escape_curl "$registry_user")" \
      "$(escape_curl "$registry_token")" >"$auth_cfg"
  )
  local resp
  resp="$(curl -fsSL --config "$auth_cfg" "${token_url}?scope=repository:${repo}:pull,push")"
  rm -f "$auth_cfg"
  local tok
  tok="$(printf '%s' "$resp" | jq -r '.token // .access_token // empty')"
  if [ -z "$tok" ]; then
    echo "Failed to obtain registry token for $repo" >&2
    return 1
  fi
  printf '%s' "$tok"
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

accept_header="application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json"

declare -a tokens=()
declare -a content_types=()
declare -a digests=()
declare -a prev_digests=()
declare -a prev_ctypes=()

# Phase 1: fetch and verify every source manifest before mutating any tag,
# and record any existing target manifest so we can roll back a partial failure.
for i in "${!repos[@]}"; do
  repo="${repos[$i]}"
  token="$(get_bearer_token "$repo")"
  tokens[$i]="$token"

  hdr_file="$work/get-headers-$i"
  body_file="$work/manifest-$i"
  bearer_cfg="$work/bearer-$i.cfg"
  (
    umask 077
    printf 'header = "Authorization: Bearer %s"\n' "$(escape_curl "$token")" >"$bearer_cfg"
  )

  http_code="$(curl -sS -o "$body_file" -D "$hdr_file" -w '%{http_code}' \
    --config "$bearer_cfg" \
    -H "Accept: $accept_header" \
    "${registry_url}/v2/${repo}/manifests/${source_tag}")"

  if [ "$http_code" != "200" ]; then
    echo "Source image ${repo}:${source_tag} not found or unreadable (HTTP ${http_code})" >&2
    exit 1
  fi

  ctype="$(header_value "$hdr_file" "content-type")"
  if [ -z "$ctype" ]; then
    echo "Missing Content-Type header for ${repo}:${source_tag}" >&2
    exit 1
  fi

  actual_digest="$(sha256_file "$body_file")"
  reported_digest="$(header_value "$hdr_file" "docker-content-digest")"
  if [ -n "$reported_digest" ] && [ "$reported_digest" != "$actual_digest" ]; then
    echo "Digest mismatch for ${repo}:${source_tag}: header=${reported_digest}, body=${actual_digest}" >&2
    exit 1
  fi

  content_types[$i]="$ctype"
  digests[$i]="$actual_digest"

  # Snapshot existing target_tag if present (best effort for rollback on split failure).
  prev_hdr="$work/prev-headers-$i"
  prev_body="$work/prev-manifest-$i"
  prev_code="$(curl -sS -o "$prev_body" -D "$prev_hdr" -w '%{http_code}' \
    --config "$bearer_cfg" \
    -H "Accept: $accept_header" \
    "${registry_url}/v2/${repo}/manifests/${target_tag}" || true)"
  if [ "$prev_code" = "200" ]; then
    prev_ctypes[$i]="$(header_value "$prev_hdr" "content-type")"
    prev_digests[$i]="$(sha256_file "$prev_body")"
  else
    prev_ctypes[$i]=""
    prev_digests[$i]=""
    rm -f "$prev_body"
  fi
done

rollback_promoted() {
  local rollback_count="$1"
  local failed_repo="$2"
  local split_repos=()
  for ((j = 0; j < rollback_count; j++)); do
    local r="${repos[$j]}"
    local prev_body="$work/prev-manifest-$j"
    local prev_ct="${prev_ctypes[$j]}"
    local prev_d="${prev_digests[$j]}"
    local bearer_cfg="$work/bearer-$j.cfg"
    if [ -n "$prev_d" ] && [ -n "$prev_ct" ] && [ -f "$prev_body" ]; then
      local rb_code
      rb_code="$(curl -sS -X PUT -o /dev/null -w '%{http_code}' \
        --config "$bearer_cfg" \
        -H "Content-Type: $prev_ct" \
        --data-binary "@${prev_body}" \
        "${registry_url}/v2/${r}/manifests/${target_tag}" || true)"
      if [[ "$rb_code" =~ ^20[012]$ ]]; then
        echo "Rolled back ${r}:${target_tag} to previous digest ${prev_d}" >&2
      else
        echo "Failed to roll back ${r}:${target_tag} (HTTP ${rb_code}); previous digest was ${prev_d}" >&2
        split_repos+=("${r} (previous: ${prev_d})")
      fi
    else
      echo "Cannot automatically revert ${r}:${target_tag} (no previous tag existed)" >&2
      split_repos+=("${r} (no previous tag)")
    fi
  done
  if [ "${#split_repos[@]}" -gt 0 ]; then
    echo "Tag ${target_tag} is left split across: ${split_repos[*]} vs ${failed_repo}." >&2
  fi
  echo "Re-run Deploy with version ${source_tag} (or promote-tag.sh ${source_tag} ${target_tag} ${repos[*]})." >&2
}

# Phase 2: attach target_tag to the exact same manifest bytes for every repo.
for i in "${!repos[@]}"; do
  repo="${repos[$i]}"
  body_file="$work/manifest-$i"
  bearer_cfg="$work/bearer-$i.cfg"
  put_hdr="$work/put-headers-$i"
  put_body="$work/put-body-$i"
  ctype="${content_types[$i]}"
  expected_digest="${digests[$i]}"

  http_code="$(curl -sS -X PUT -o "$put_body" -D "$put_hdr" -w '%{http_code}' \
    --config "$bearer_cfg" \
    -H "Content-Type: $ctype" \
    --data-binary "@${body_file}" \
    "${registry_url}/v2/${repo}/manifests/${target_tag}")"

  if [[ ! "$http_code" =~ ^20[012]$ ]]; then
    echo "Failed to promote ${repo}:${target_tag} (HTTP ${http_code}): $(cat "$put_body")" >&2
    if [ "$i" -gt 0 ]; then
      rollback_promoted "$i" "$repo"
    fi
    exit 1
  fi

  put_digest="$(header_value "$put_hdr" "docker-content-digest")"
  if [ -n "$put_digest" ] && [ "$put_digest" != "$expected_digest" ]; then
    echo "Promoted digest changed unexpectedly for ${repo}:${target_tag}: expected=${expected_digest}, got=${put_digest}" >&2
    rollback_promoted "$((i + 1))" "$repo"
    exit 1
  fi

  echo "Promoted ${repo}:${source_tag} -> ${target_tag} (${expected_digest})"
done
