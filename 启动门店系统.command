#!/bin/sh
set -eu
cd "$(dirname "$0")"
url='http://127.0.0.1:8720/'
if curl --max-time 2 --noproxy '*' -fs "$url" | grep -q '<title>门店海报和图文系统'; then
  exec open "$url"
fi
exec sh ./deploy.sh --open
