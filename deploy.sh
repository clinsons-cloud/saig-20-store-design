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
  if ! python3 -B -c 'import sys; assert sys.version_info >= (3,9)' 2>/dev/null; then
    echo '请先安装 Python 3.9 或更高版本。' >&2
    exit 1
  fi
  echo '正在为本系统安装图片处理依赖，仅写入项目虚拟环境。'
  if ! test -x .venv/bin/python3; then
    python3 -m venv .venv
  fi
  python_bin=.venv/bin/python3
  "$python_bin" -m pip install --only-binary=:all: --disable-pip-version-check -r requirements.txt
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
