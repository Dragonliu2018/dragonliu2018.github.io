#!/usr/bin/env bash
# Commit one article and its assets in the independent blog repository; never push.
set -euo pipefail
SLUG="${1:-}"
[[ "$SLUG" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || { echo "Usage: commit-article.sh <slug>" >&2; exit 1; }
cd "$(git rev-parse --show-toplevel)"
mapfile -d '' -t MATCHES < <(find src/pages/articles/_md -type f -name "$SLUG.md" -print0)
[[ ${#MATCHES[@]} -eq 1 ]] || { echo "Expected exactly one article named $SLUG.md" >&2; exit 1; }
PATHS=("${MATCHES[0]}")
[[ ! -d "public/images/articles/$SLUG" ]] || PATHS+=("public/images/articles/$SLUG")
git add -- "${PATHS[@]}"
git commit --only -m "blog: $SLUG" -- "${PATHS[@]}"
echo "Article and assets committed. Publish with: git push origin main"
