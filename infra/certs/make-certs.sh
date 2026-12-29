#!/bin/sh
# Makes a private certificate authority (CA) and one certificate per identity.
# Real meshes do this in the control plane and replace certificates often.
# Nothing here is stored in git: files go to Docker volumes on your laptop.
set -eu

DAYS=30
if openssl x509 -checkend 86400 -noout -in /certs/pricing/cert.pem 2>/dev/null; then
  echo "[CERTS] existing certificates are still valid, keeping them"
  exit 0
fi

work=$(mktemp -d)
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days "$DAYS" \
  -subj "/CN=day20 learning CA" -keyout "$work/ca.key" -out "$work/ca.pem" 2>/dev/null

for name in gateway orders pricing; do
  dir=/certs/$name
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
    -subj "/CN=$name" -keyout "$dir/key.pem" -out "$work/$name.csr" 2>/dev/null
  # The URI name is the identity that the other side checks.
  printf 'subjectAltName=URI:spiffe://day20.local/%s\nextendedKeyUsage=serverAuth,clientAuth\n' "$name" > "$work/$name.ext"
  openssl x509 -req -in "$work/$name.csr" -CA "$work/ca.pem" -CAkey "$work/ca.key" -CAcreateserial \
    -days "$DAYS" -extfile "$work/$name.ext" -out "$dir/cert.pem" 2>/dev/null
  cp "$work/ca.pem" "$dir/ca.pem"
  # Envoy runs as user 101 in its image. Only that user may read the private key.
  chown 101:101 "$dir"/*.pem
  chmod 400 "$dir/key.pem"
  echo "[CERTS] made certificate for spiffe://day20.local/$name"
done

# The CA key is thrown away, so nobody can sign new identities later.
rm -rf "$work"
