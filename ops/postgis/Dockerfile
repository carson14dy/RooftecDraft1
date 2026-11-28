# PostgreSQL 18 with PostGIS for development, CI and the Oracle Cloud server.
# The official postgres image is multi-arch (amd64 and arm64). The postgis/postgis
# image is amd64-only, and the Always Free A1 server is arm64, so PostGIS is installed
# here from the PostgreSQL project's apt repository, which the base image already uses.
FROM postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328

# PostGIS is pinned to the build made for this base. 3.7.0 is built for PostgreSQL 18.7 and fails on 18.6
# ("undefined symbol: heap_datum_check", 2026-11-15). The apt repository keeps only current builds: it dropped
# 3.6.4 by 2026-11-28, so the base moved to 18.7 with 3.7.0. Move the base image and this pin together.
ARG POSTGIS_VERSION=3.7.0+dfsg-2.pgdg13+1

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      postgresql-18-postgis-3=${POSTGIS_VERSION} postgresql-18-postgis-3-scripts=${POSTGIS_VERSION} \
 && rm -rf /var/lib/apt/lists/*

COPY 10-postgis.sql /docker-entrypoint-initdb.d/
