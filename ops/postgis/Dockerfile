# PostgreSQL 18 with PostGIS for development, CI and the Oracle Cloud server.
# The official postgres image is multi-arch (amd64 and arm64). The postgis/postgis
# image is amd64-only, and the Always Free A1 server is arm64, so PostGIS is installed
# here from the PostgreSQL project's apt repository, which the base image already uses.
FROM postgres:18.6-trixie@sha256:bd5dfa494a5a259704365813dbfa5fa6b3e69be7348d43b547f540c730478583

RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-18-postgis-3 postgresql-18-postgis-3-scripts \
 && rm -rf /var/lib/apt/lists/*

COPY 10-postgis.sql /docker-entrypoint-initdb.d/
