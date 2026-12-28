#!/usr/bin/env bash
# Render frames [S, E) of a page into JPGs, restarting the browser every STEP frames (as apply_ai3d.sh does).
# usage: render_chunk.sh <page> <S> <E> <W> <H> '<params json>' <jpgdir>
#   <page>: a file name in w/work/v4_upgrade/web/ (e.g. ai3d.html) or a repo path (w/work/.../x.html)
set -euo pipefail
cd "$(dirname "$0")"
PAGE=$1 S=$2 E=$3 W=$4 H=$5 P=$6 OUT=$7 STEP=${STEP:-60}
[[ "$PAGE" == */* ]] || PAGE="w/work/v4_upgrade/web/$PAGE"
[ -f "$PAGE" ] || { echo "page not found: $PAGE" >&2; exit 2; }
mkdir -p "$OUT"; s=$S
while [ "$s" -lt "$E" ]; do e=$(( s+STEP<E ? s+STEP : E ))
  node render.mjs "$PAGE" /tmp/unused.mp4 "$e" "$W" "$H" "$P" --start "$s" --jpgdir "$OUT"; s=$e; done
n=$(ls "$OUT" | grep -c '\.jpg$' || true)
[ "$n" -eq $((E-S)) ] || { echo "expected $((E-S)) frames, got $n" >&2; exit 3; }
echo "chunk ok: frames $S..$((E-1)) ($n)"
