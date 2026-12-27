import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("local demo/admin login, role isolation, and server-only provider keys", async (t) => {
  const port = 18000 + Math.floor(Math.random() * 12000);
  const child = spawn(process.execPath, ["scripts/dev-api.mjs"], {
    cwd: root,
    env: {
      ...process.env,
      API_HOST: "127.0.0.1",
      API_PORT: String(port),
      APP_BASE_URL: `http://127.0.0.1:${port}`,
    },
    stdio: "ignore",
  });
  t.after(() => child.kill("SIGTERM"));
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/api/health`)).ok;
      if (ready) break;
    } catch {}
    await delay(100);
  }
  assert.ok(ready, "development API starts without external services");
  const base = `http://127.0.0.1:${port}`;
  const login = async (username) => {
    const response = await fetch(`${base}/api/local-auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password: "123456789" }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    return { body, cookie: response.headers.get("set-cookie").split(";")[0] };
  };
  const admin = await login("admin");
  const adminHeaders = {
    cookie: admin.cookie,
    "x-csrf-token": admin.body.csrfToken,
    "content-type": "application/json",
  };
  assert.equal(
    (await fetch(`${base}/api/admin/overview`, { headers: adminHeaders }))
      .status,
    200,
  );
  const save = await fetch(`${base}/api/admin/providers`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      presetId: "openai",
      apiKey: "server-secret-test",
      model: "gpt-test",
    }),
  });
  assert.equal(save.status, 200);
  const saveBody = await save.json();
  assert.equal(
    JSON.stringify(saveBody).includes("server-secret-test"),
    false,
    "API key is not sent back to the browser",
  );
  const active = await fetch(
    `${base}/api/admin/providers/${encodeURIComponent(saveBody.provider.id)}/activate`,
    { method: "POST", headers: adminHeaders, body: JSON.stringify({}) },
  );
  assert.equal(
    active.status,
    400,
    "unverified provider cannot be marked ready for app requests",
  );
  assert.equal(
    (await fetch(`${base}/api/health`).then((r) => r.json())).modelConfigured,
    false,
    "a saved key/model alone is not reported as a verified connection",
  );
  const createUser = await fetch(`${base}/api/admin/users`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      username: "newdesigner",
      name: "New Designer",
      role: "designer",
      password: "a-strong-demo-password",
    }),
  });
  assert.equal(
    createUser.status,
    201,
    "admin can provision a local user with a hashed password",
  );
  const newLogin = await fetch(`${base}/api/local-auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username: "newdesigner",
      password: "a-strong-demo-password",
    }),
  });
  assert.equal(newLogin.status, 200);
  const demo = await login("demo");
  assert.equal(
    (
      await fetch(`${base}/api/admin/overview`, {
        headers: { cookie: demo.cookie },
      })
    ).status,
    403,
  );
});
