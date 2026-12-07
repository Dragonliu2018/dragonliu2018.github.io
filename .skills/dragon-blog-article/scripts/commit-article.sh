#!/usr/bin/env bash
# Validate, build, stage, and commit one article plus its referenced image directories.
# This script never pushes and refuses to include pre-existing staged changes.
set -euo pipefail

DRY_RUN=false
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
  shift
fi

SLUG="${1:-}"
MESSAGE="${2:-}"
if [[ -z "$SLUG" || ! "$SLUG" =~ ^[a-z0-9-]+$ ]]; then
  echo "ERROR: Usage: commit-article.sh [--dry-run] <slug> [commit-message]" >&2
  exit 1
fi

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

MATCHES=()
while IFS= read -r match; do MATCHES+=("$match"); done < <(find src/content/articles -type f -name "$SLUG.md" -print)
if [[ ${#MATCHES[@]} -eq 0 ]]; then
  echo "ERROR: Cannot find src/content/articles/**/$SLUG.md" >&2
  exit 1
fi
if [[ ${#MATCHES[@]} -gt 1 ]]; then
  printf 'ERROR: Multiple articles use slug %s:\n' "$SLUG" >&2
  printf '  %s\n' "${MATCHES[@]}" >&2
  exit 1
fi
ARTICLE="${MATCHES[0]}"

bash .skills/dragon-blog-article/scripts/check-article.sh "$ARTICLE"

ASSET_DIRS=()
while IFS= read -r directory; do ASSET_DIRS+=("$directory"); done < <(
  node .skills/dragon-blog-article/scripts/list-image-dirs.mjs "$ARTICLE"
)

echo "Article: $ARTICLE"
if [[ ${#ASSET_DIRS[@]} -gt 0 ]]; then
  printf 'Assets:  %s\n' "${ASSET_DIRS[@]}"
else
  echo "Assets:  none"
fi

if $DRY_RUN; then
  echo "✓ Dry run complete; nothing staged or committed."
  exit 0
fi

if ! git diff --cached --quiet; then
  echo "ERROR: The index already contains staged changes. Commit or unstage them first." >&2
  exit 1
fi

npm run build

git add -- "$ARTICLE"
for directory in "${ASSET_DIRS[@]}"; do
  [[ -d "$directory" ]] && git add -A -- "$directory"
done

if git diff --cached --quiet; then
  echo "ERROR: No article changes to commit." >&2
  exit 1
fi

git commit -m "${MESSAGE:-blog: add $SLUG}"
echo "✓ Committed article. Push remains a separate explicit action."
