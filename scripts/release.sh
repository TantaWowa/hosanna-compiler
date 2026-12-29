#!/usr/bin/env bash
# Dispatch the reviewed npm distribution workflow. Local files are never published.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

RELEASE_VERSION="${1:-}"
RELEASE_PUBLISH=false
CHECK_TRUST=false
if [ "$RELEASE_VERSION" = --check-trust ] && [ "$#" = 1 ]; then
  CHECK_TRUST=true
  RELEASE_VERSION=""
elif [[ ! "$RELEASE_VERSION" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo 'Usage: npm run release -- <exact-version> [--publish | --dry-run] or npm run release -- --check-trust'
  exit 1
fi
shift
if [ "$#" -gt 1 ]; then
  echo 'Choose one of --publish or --dry-run.'
  exit 1
fi
case "${1:---dry-run}" in
  --publish) RELEASE_PUBLISH=true ;;
  --dry-run) ;;
  *) echo 'Choose one of --publish or --dry-run.'; exit 1 ;;
esac

if [ "$RELEASE_PUBLISH" = true ] || [ "$CHECK_TRUST" = true ]; then
  RELEASE_REF=main
else
  RELEASE_REF=$(git branch --show-current)
  if [ -z "$RELEASE_REF" ]; then
    echo 'Preview requires a pushed branch. Check out the branch to preview first.'
    exit 1
  fi
fi
RELEASE_SOURCE_SHA=$(git ls-remote origin "refs/heads/$RELEASE_REF" | awk '{print $1}')
if [[ ! "$RELEASE_SOURCE_SHA" =~ ^[a-f0-9]{40}$ ]]; then
  echo "Branch $RELEASE_REF is not available on origin. Push it before requesting a preview."
  exit 1
fi
if [ "$CHECK_TRUST" = true ]; then
  gh workflow run npm-release.yml --ref main --raw-field "source_sha=$RELEASE_SOURCE_SHA" --raw-field check_trust=true --raw-field publish=false
  exit
fi
if [ "$RELEASE_PUBLISH" = true ] && [ -n "$(git status --porcelain)" ]; then
  echo 'Commit, push and merge changes before publishing from a clean checkout of main.'
  exit 1
fi
if [ "$(git rev-parse HEAD)" != "$RELEASE_SOURCE_SHA" ]; then
  echo "HEAD must match origin/$RELEASE_REF. Push the reviewed changes and merge them into main before publication."
  exit 1
fi

echo "Dispatching npm release $RELEASE_VERSION from $RELEASE_REF at $RELEASE_SOURCE_SHA, publish=$RELEASE_PUBLISH"
gh workflow run npm-release.yml --ref "$RELEASE_REF" \
  --field "version=$RELEASE_VERSION" \
  --field "source_sha=$RELEASE_SOURCE_SHA" \
  --raw-field "publish=$RELEASE_PUBLISH"
echo 'Follow the Compiler npm distribution run in GitHub Actions. Dispatch success does not confirm publication.'
