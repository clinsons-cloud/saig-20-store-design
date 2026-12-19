#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
if test -x .venv/bin/python3; then
  python_bin=.venv/bin/python3
else
  python_bin=python3
fi
if ! "$python_bin" -B -c 'import sys, PIL; assert sys.version_info >= (3,9) and (10,3) <= tuple(map(int, PIL.__version__.split(".")[:2])) < (13,0)' 2>/dev/null; then
  echo '需要 Python 3.9+ 和 Pillow。请按 DEPLOY.md 安装项目依赖后重试。' >&2
  exit 1
fi
STUDIO_REVISION=''
if test -d .git && command -v git >/dev/null; then
  STUDIO_REVISION=$(git rev-parse --verify HEAD)
  changes=$(git --no-optional-locks status --porcelain --untracked-files=normal)
  if test -n "$changes"; then
    STUDIO_REVISION=''
  fi
elif test -f REVISION.txt; then
  STUDIO_REVISION=$(head -n 1 REVISION.txt)
fi
export STUDIO_REVISION
exec "$python_bin" -B -u -m backend.server "$@"
