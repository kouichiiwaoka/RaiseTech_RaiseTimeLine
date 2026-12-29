#!/bin/sh
# テスト用のPostgreSQLを、TLSの接続だけを受けるようにする。postgresイメージの/docker-entrypoint-initdb.dに置き、最初の起動で1回だけ動く。
# 証明書と鍵はコンテナの中で毎回作り、リポジトリには置かない。クライアントに渡すCAは$PGDATA/ca.crt。
# 証明書の名前はTLS_NAMES（例: DNS:localhost,DNS:db）で渡す。
set -eu
cd "$PGDATA"

openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=test-ca" -keyout ca.key -out ca.crt
openssl req -newkey rsa:2048 -nodes -subj "/CN=test-db" -keyout server.key -out server.csr
printf 'subjectAltName=%s\n' "$TLS_NAMES" > server.ext
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 2 -extfile server.ext -out server.crt
chmod 600 server.key ca.key

echo "ssl = on" >> postgresql.conf
sed -i 's/^host /hostssl /' pg_hba.conf
