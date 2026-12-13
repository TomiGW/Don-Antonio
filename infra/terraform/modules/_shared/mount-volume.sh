#!/bin/bash
# Uso: don-antonio-mount-volume <dispositivo> <punto-de-montaje>
# Formatea (solo si esta en blanco) y monta un block volume de forma persistente.
set -euo pipefail
DEV="$1"
MNT="$2"
for i in $(seq 1 60); do
  [ -b "$DEV" ] && break
  sleep 5
done
[ -b "$DEV" ] || { echo "el volumen $DEV no aparecio" >&2; exit 1; }
blkid "$DEV" >/dev/null 2>&1 || mkfs.xfs -L "$(basename "$MNT")" "$DEV"
mkdir -p "$MNT"
uuid=$(blkid -s UUID -o value "$DEV")
grep -q "$uuid" /etc/fstab || echo "UUID=$uuid $MNT xfs defaults,nofail 0 2" >> /etc/fstab
mountpoint -q "$MNT" || mount "$MNT"
