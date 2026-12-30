set -euo pipefail

if [[ $(uname -s) == Darwin && "$PKG_TARGET" == node18-linux-* ]]; then
  case "$PKG_TARGET" in
    node18-linux-x64) platform=linux/amd64 ;;
    node18-linux-arm64) platform=linux/arm64 ;;
    *) exit 1 ;;
  esac
  export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
  : "${HSC_LINUX_VM_ROOT:?Set HSC_LINUX_VM_ROOT to the Studio VM scratch directory}"
  if ! vm_root=$(cd -- "$HSC_LINUX_VM_ROOT" && pwd -P) ||
     [[ "$vm_root" != /Volumes/x/* || $(df -P "$vm_root" | awk 'NR == 2 {print $NF}') != /Volumes/x ]] ||
     ! home=$(mktemp -d "$vm_root/hsc.XXXXXX"); then
    echo "Cannot create a private VM directory on /Volumes/x as $(id -un)." >&2
    stat -f '%N %Sp %Su:%Sg' "$HSC_LINUX_VM_ROOT" >&2 || true
    ls -lde /Volumes/x "$HSC_LINUX_VM_ROOT" >&2 || true
    df -P /Volumes/x "$HSC_LINUX_VM_ROOT" >&2 || true
    exit 1
  fi
  export HOME="$home" TMPDIR="$home" DOCKER_CONFIG="$home/.docker" DOCKER_HOST="unix://$home/.colima/default/docker.sock"
  unset COLIMA_HOME COLIMA_CONFIG_PATH DOCKER_CONTEXT DOCKER_CERT_PATH DOCKER_TLS_VERIFY LIMA_HOME SSH_AUTH_SOCK
  trap '
    if [[ -f "$home/.colima/default/colima.yaml" ]]; then
      colima delete --force --data
    fi
    rm -rf -- "$home"
  ' EXIT
  mkdir -p "$DOCKER_CONFIG"
  colima start --vm-type vz --vz-rosetta --cpus 4 --memory 6 --disk 14 --mount none \
    --activate=false --template=false --ssh-config=false --port-forwarder none
  image="node:$(cat .nvmrc)-bookworm"
  container=$(docker create -i --platform "$platform" --user node --workdir /home/node \
    --env PKG_TARGET --env BINARY_NAME --env RELEASE_VERSION "$image" \
    bash -ec 'tar -xf - && bash scripts/build-npm-binary.sh')
  git archive HEAD | docker start -ai "$container"
  test "$(docker inspect -f '{{.State.ExitCode}}' "$container")" = 0
  mkdir -p dist/bin
  for file in "$BINARY_NAME" THIRD_PARTY_NOTICES.txt; do
    docker cp "$container:/home/node/dist/bin/$file" "dist/bin/$file"
  done
  exit 0
fi

test "node18-$(node -p 'process.platform === "darwin" ? "macos" : process.platform')-$(node -p process.arch)" = "$PKG_TARGET"
if [[ $(uname -s) == Darwin ]]; then
  PKG_CACHE_PATH=$(mktemp -d "${RUNNER_TEMP:?}/hsc-pkg.XXXXXX")
  export PKG_CACHE_PATH
fi
npm ci --ignore-scripts --no-audit --no-fund
npm version "$RELEASE_VERSION" --no-git-tag-version --ignore-scripts --allow-same-version
npm run build:distro
mkdir -p dist/bin
node_modules/.bin/pkg --config dist/distro/pkg.config.json dist/distro/cli.js --compress Brotli \
  --options max-old-space-size=4096 --targets "$PKG_TARGET" --output "dist/bin/$BINARY_NAME"
cp dist/distro/THIRD_PARTY_NOTICES.txt dist/bin/THIRD_PARTY_NOTICES.txt
if [[ $(uname -s) == Darwin ]]; then
  case "$PKG_TARGET" in
    node18-macos-x64) lipo -verify_arch x86_64 "dist/bin/$BINARY_NAME" ;;
    node18-macos-arm64) lipo -verify_arch arm64 "dist/bin/$BINARY_NAME" ;;
  esac
fi
node scripts/smoke-npm-binary.mjs "dist/bin/$BINARY_NAME" "$RELEASE_VERSION"
