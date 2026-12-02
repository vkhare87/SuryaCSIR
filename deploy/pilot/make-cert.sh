#!/bin/sh
# Runs each time nginx starts. Makes a self-signed certificate once, if there
# is none. To use an institute certificate, put surya.crt + surya.key in
# deploy/pilot/certs/ and restart the web container.
set -e
d=/etc/nginx/certs
[ -f "$d/surya.crt" ] && [ -f "$d/surya.key" ] && exit 0
san="DNS:localhost,IP:127.0.0.1"
case "$SERVER_NAME" in
  *[!0-9.]*) san="DNS:$SERVER_NAME,$san" ;;
  *)         san="IP:$SERVER_NAME,$san" ;;
esac
openssl req -x509 -newkey rsa:2048 -nodes -days 1825 \
  -keyout "$d/surya.key" -out "$d/surya.crt" \
  -subj "/CN=$SERVER_NAME" -addext "subjectAltName=$san"
echo "make-cert: self-signed certificate made for $SERVER_NAME"
