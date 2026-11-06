-- Runs once, on the first start of an empty database: enable PostGIS.
-- Migration 001 (T4) repeats this idempotently.
CREATE EXTENSION IF NOT EXISTS postgis;
