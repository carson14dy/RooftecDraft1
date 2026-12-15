import type express from "express";
import type pg from "pg";

import { type ApiOptions, createApi } from "./api";
import { type Auth, type AuthOptions, createAuth } from "./auth";
import { openRuntimePools, type RequestPool } from "./db-logins";
import { checkHealth, type Health } from "./health";

/**
 * What the server runs on once the database is migrated (T12 review F12): the API on the request login (rooftec_web),
 * Better Auth on the sign-in login (rooftec_auth), and the health check on the request login, so "db":"ok" proves that
 * login connects. server/app.ts and the integration tests' worlds both build it here, so the tests check the wiring
 * the server uses (F12 review, tests-2).
 */
export interface Runtime {
  requests: RequestPool;
  authPool: pg.Pool;
  auth: Auth;
  router: express.Router;
  health(): Promise<Health>;
  end(): Promise<void>;
}

export async function startRuntime(owner: pg.Pool, ownerUrl: string, secret: string, authOptions: AuthOptions, apiOptions: ApiOptions = {}): Promise<Runtime> {
  const pools = await openRuntimePools(owner, ownerUrl, secret);
  const end = async () => {
    await Promise.allSettled([pools.requests.end(), pools.auth.end()]);
  };
  try {
    const auth = createAuth(pools.auth, { ...authOptions, auditPool: pools.requests });
    const router = createApi(pools.requests, auth, apiOptions);
    return { requests: pools.requests, authPool: pools.auth, auth, router, health: () => checkHealth(pools.requests), end };
  } catch (error) {
    await end();
    throw error;
  }
}
