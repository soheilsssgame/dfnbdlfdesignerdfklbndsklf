import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function startServer(dataDir) {
  const probe = await import("node:net");
  const portServer = probe.createServer();
  await new Promise((resolveListen) =>
    portServer.listen(0, "127.0.0.1", resolveListen),
  );
  const port = portServer.address().port;
  await new Promise((resolveClose) => portServer.close(resolveClose));
  const env = {
    ...process.env,
    ROLNEGAR_DESKTOP_LOCAL: "true",
    ROLNEGAR_DATA_DIR: dataDir,
    NODE_ENV: "production",
    ADMIN_PASSWORD: "test-only-strong-password",
    DEMO_PASSWORD: "123456789",
    DEMO_AUTH_ENABLED: "true",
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
  ])
    delete env[key];
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: root,
    env,
    stdio: "ignore",
  });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/api/health`)).ok;
      if (ready) break;
    } catch {}
    await delay(100);
  }
  assert.ok(
    ready,
    "standalone backend starts without a database or object store",
  );
  return { child, base: `http://127.0.0.1:${port}` };
}

test("standalone local projects and assets persist encrypted across server restarts", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "rolenegar-local-test-"));
  t.after(async () => rm(dataDir, { recursive: true, force: true }));
  let { child, base } = await startServer(dataDir);
  t.after(() => child.kill("SIGTERM"));

  const health = await fetch(`${base}/api/health`).then((response) =>
    response.json(),
  );
  assert.equal(health.localLoginEnabled, true);
  assert.equal(health.storageConfigured, true);
  assert.equal(health.databaseReady, false);
  assert.equal(health.modelConfigured, false);
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<div id="root"/);
  const demoLogin = await fetch(`${base}/api/local-auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "demo", password: "123456789" }),
  });
  assert.equal(demoLogin.status, 200);
  assert.equal((await demoLogin.json()).role, "designer");

  const login = await fetch(`${base}/api/local-auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username: "admin",
      password: "test-only-strong-password",
    }),
  });
  assert.equal(login.status, 200);
  const auth = await login.json();
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const headers = {
    cookie,
    "x-csrf-token": auth.csrfToken,
    "content-type": "application/json",
  };

  const empty = await fetch(`${base}/api/projects`, { headers }).then((r) =>
    r.json(),
  );
  assert.deepEqual(
    empty.projects,
    [],
    "first-run workspace has no demo projects",
  );
  const created = await fetch(`${base}/api/projects`, {
    method: "POST",
    headers,
    body: JSON.stringify({ title: "local persistence check" }),
  });
  assert.equal(created.status, 201);
  const project = (await created.json()).project;

  const reservation = await fetch(`${base}/api/projects/${project.id}/assets`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "notes.txt",
      size: 26,
      type: "text/plain",
      role: "reference",
    }),
  });
  assert.equal(reservation.status, 201);
  const asset = (await reservation.json()).asset;
  const payload = Buffer.from("Standalone local file data");
  assert.equal(payload.length, 26);
  const upload = await fetch(`${base}/api/assets/${asset.id}/content`, {
    method: "PUT",
    headers: {
      cookie,
      "x-csrf-token": auth.csrfToken,
      "content-type": "text/plain",
    },
    body: payload,
  });
  assert.equal(upload.status, 200);
  const providerSave = await fetch(`${base}/api/admin/providers`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      presetId: "openai",
      apiKey: "persisted-server-key",
      model: "not-yet-tested",
    }),
  });
  assert.equal(providerSave.status, 200);
  assert.equal(
    JSON.stringify(await providerSave.json()).includes("persisted-server-key"),
    false,
  );
  const newUser = await fetch(`${base}/api/admin/users`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      username: "localdesigner",
      name: "Local Designer",
      role: "designer",
      password: "designer-password-2026",
    }),
  });
  assert.equal(newUser.status, 201);

  const savedFile = await readFile(join(dataDir, "local-store.bin"), "utf8");
  assert.equal(
    savedFile.includes("local persistence check"),
    false,
    "project state is encrypted at rest",
  );
  child.kill("SIGTERM");
  await new Promise((resolveExit) => child.once("exit", resolveExit));
  ({ child, base } = await startServer(dataDir));

  const relogin = await fetch(`${base}/api/local-auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username: "admin",
      password: "test-only-strong-password",
    }),
  });
  assert.equal(relogin.status, 200);
  const secondAuth = await relogin.json();
  const secondCookie = relogin.headers.get("set-cookie").split(";")[0];
  const secondHeaders = {
    cookie: secondCookie,
    "x-csrf-token": secondAuth.csrfToken,
  };
  const list = await fetch(`${base}/api/projects`, {
    headers: secondHeaders,
  }).then((r) => r.json());
  assert.equal(list.projects.length, 1);
  assert.equal(list.projects[0].title, "local persistence check");
  assert.equal(list.projects[0].references[0].id, asset.id);
  const overview = await fetch(`${base}/api/admin/overview`, {
    headers: secondHeaders,
  }).then((r) => r.json());
  assert.equal(overview.providers[0].configured, true);
  assert.equal(
    JSON.stringify(overview).includes("persisted-server-key"),
    false,
  );
  const designerLogin = await fetch(`${base}/api/local-auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username: "localdesigner",
      password: "designer-password-2026",
    }),
  });
  assert.equal(
    designerLogin.status,
    200,
    "locally created user survives restart",
  );
  const downloaded = await fetch(`${base}/api/assets/${asset.id}/content`, {
    headers: secondHeaders,
  });
  assert.equal(
    Buffer.from(await downloaded.arrayBuffer()).toString(),
    "Standalone local file data",
  );
});
