import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("enterprise API fails closed without configured identity and database", async (t) => {
  const port = 15000 + Math.floor(Math.random() * 15000);
  const env = {
    ...process.env,
    API_HOST: "127.0.0.1",
    API_PORT: String(port),
    APP_BASE_URL: `http://127.0.0.1:${port}`,
  };
  for (const key of [
    "DATABASE_URL",
    "OIDC_ISSUER",
    "OIDC_CLIENT_ID",
    "WORKSPACE_ID",
    "OIDC_WORKSPACE_CLAIM",
    "S3_ENDPOINT",
    "S3_ACCESS_KEY",
    "S3_SECRET_KEY",
    "AI_API_KEY",
    "AI_MODEL",
    "AI_BASE_URL",
    "AI_VISION_ENABLED",
  ])
    delete env[key];
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: root,
    env,
    stdio: "ignore",
  });
  t.after(() => child.kill("SIGTERM"));

  let health;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) {
        health = await response.json();
        break;
      }
    } catch {}
    await delay(100);
  }
  assert.ok(
    health,
    "API should start for readiness checks without backing services",
  );
  assert.equal(health.authConfigured, false);
  assert.equal(health.databaseReady, false);
  assert.equal(health.storageConfigured, false);
  assert.equal(health.modelConfigured, false);
  assert.equal(health.visionEnabled, false);

  const auth = await fetch(`http://127.0.0.1:${port}/api/auth/session`).then(
    (response) => response.json(),
  );
  assert.equal(auth.authenticated, false);
  assert.equal(auth.loginEnabled, false);

  const projects = await fetch(`http://127.0.0.1:${port}/api/projects`);
  assert.equal(
    projects.status,
    401,
    "project data must never be served anonymously",
  );

  const login = await fetch(`http://127.0.0.1:${port}/api/auth/login`);
  assert.equal(
    login.status,
    503,
    "SSO login must be unavailable until configured",
  );
});
