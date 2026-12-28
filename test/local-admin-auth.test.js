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
      NODE_OPTIONS:
        `${process.env.NODE_OPTIONS || ""} --import=${resolve(root, "test/mock-provider-fetch.mjs")}`.trim(),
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
  const initialOverviewResponse = await fetch(`${base}/api/admin/overview`, {
    headers: adminHeaders,
  });
  assert.equal(initialOverviewResponse.status, 200);
  const initialOverview = await initialOverviewResponse.json();
  assert.equal(
    initialOverview.presets.find((preset) => preset.id === "tokenrouter")
      .baseUrl,
    "https://tokerouter.com/v1",
  );
  assert.equal(
    initialOverview.presets.find((preset) => preset.id === "gapgpt").baseUrl,
    "https://api.gapgpt.ir/v1",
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
  assert.equal(save.status, 400);
  assert.match((await save.json()).error, /ابتدا.*مدل‌ها را دریافت/);
  const overviewAfterRejectedSave = await fetch(`${base}/api/admin/overview`, {
    headers: adminHeaders,
  }).then((r) => r.json());
  assert.equal(
    overviewAfterRejectedSave.providers.length,
    0,
    "provider cannot be persisted before its model list was fetched",
  );
  const presets = (
    await fetch(`${base}/api/admin/overview`, { headers: adminHeaders }).then(
      (response) => response.json(),
    )
  ).presets;
  assert.equal(
    presets.find((preset) => preset.id === "gapgpt").baseUrl,
    "https://api.gapgpt.ir/v1",
  );
  const chatSetup = {
    presetId: "custom",
    name: "Mock chat provider",
    baseUrl: "https://mock-provider.example/v1",
    modelsPath: "/models",
    apiKey: "separate-chat-secret",
    imageGeneration: false,
  };
  const fetchedChatModels = await fetch(`${base}/api/admin/providers/models`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      ...chatSetup,
      registerManualModel: true,
      manualModel: "mock-chat-1",
    }),
  }).then((response) => response.json());
  assert.deepEqual(fetchedChatModels.models, ["mock-chat-1"]);
  const unsavedChatTest = await fetch(`${base}/api/admin/providers/test`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      ...chatSetup,
      model: "mock-chat-1",
      prompt: "سلام",
    }),
  });
  assert.equal(
    unsavedChatTest.status,
    200,
    "unsaved settings can be tested before saving",
  );
  const savedChatResponse = await fetch(`${base}/api/admin/providers`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      ...chatSetup,
      model: "mock-chat-1",
      modelsToken: fetchedChatModels.modelsToken,
    }),
  });
  assert.equal(savedChatResponse.status, 200);
  const savedChatProvider = (await savedChatResponse.json()).provider;
  const chatTest = await fetch(
    `${base}/api/admin/providers/${encodeURIComponent(savedChatProvider.id)}/test`,
    {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ model: "mock-chat-1", prompt: "سلام" }),
    },
  );
  assert.equal(chatTest.status, 200);
  const chatActivation = await fetch(
    `${base}/api/admin/providers/${encodeURIComponent(savedChatProvider.id)}/activate`,
    {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ purpose: "chat" }),
    },
  );
  assert.equal(chatActivation.status, 200);

  const imageSetup = {
    presetId: "custom",
    name: "Mock image provider",
    baseUrl: "https://mock-provider.example/v1",
    modelsPath: "/models",
    imagePath: "/images/generations",
    apiKey: "server-secret-test",
    imageGeneration: true,
  };
  const fetchedModelsResponse = await fetch(
    `${base}/api/admin/providers/models`,
    {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify(imageSetup),
    },
  );
  assert.equal(fetchedModelsResponse.status, 200);
  const fetchedModels = await fetchedModelsResponse.json();
  assert.deepEqual(fetchedModels.models, ["mock-image-1", "mock-chat-1"]);
  const savedImageProviderResponse = await fetch(
    `${base}/api/admin/providers`,
    {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        ...imageSetup,
        model: "mock-image-1",
        modelsToken: fetchedModels.modelsToken,
      }),
    },
  );
  assert.equal(savedImageProviderResponse.status, 200);
  const savedImageProvider = (await savedImageProviderResponse.json()).provider;
  assert.equal(
    JSON.stringify(savedImageProvider).includes("server-secret-test"),
    false,
  );
  assert.equal(
    JSON.stringify(savedImageProvider).includes("separate-chat-secret"),
    false,
  );
  const imageProviderTest = await fetch(
    `${base}/api/admin/providers/${encodeURIComponent(savedImageProvider.id)}/test`,
    {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ model: "mock-image-1", prompt: "آزمون تصویر" }),
    },
  );
  assert.equal(imageProviderTest.status, 200);
  assert.match(
    (await imageProviderTest.json()).text,
    /تولید آزمایشی تصویر موفق/,
  );
  const imageProviderActivation = await fetch(
    `${base}/api/admin/providers/${encodeURIComponent(savedImageProvider.id)}/activate`,
    {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ purpose: "image" }),
    },
  );
  assert.equal(imageProviderActivation.status, 200);
  const healthAfterImageSetup = await fetch(`${base}/api/health`).then((r) =>
    r.json(),
  );
  assert.equal(healthAfterImageSetup.modelConfigured, true);
  assert.equal(
    healthAfterImageSetup.model,
    "mock-chat-1",
    "image activation does not overwrite the independent chat model",
  );
  assert.equal(healthAfterImageSetup.imageModelConfigured, true);
  assert.equal(healthAfterImageSetup.imageModel, "mock-image-1");
  const disableImageProvider = await fetch(
    `${base}/api/admin/providers/${encodeURIComponent(savedImageProvider.id)}/deactivate`,
    {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ purpose: "image" }),
    },
  );
  assert.equal(disableImageProvider.status, 200);
  const healthAfterImageDisable = await fetch(`${base}/api/health`).then((r) =>
    r.json(),
  );
  assert.equal(healthAfterImageDisable.imageModelConfigured, false);
  assert.equal(healthAfterImageDisable.modelConfigured, true);
  assert.equal(
    healthAfterImageDisable.model,
    "mock-chat-1",
    "disabling image generation leaves chat provider active",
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
