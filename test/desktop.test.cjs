const assert = require("node:assert/strict");
const test = require("node:test");
const {
  isServerReady,
  normalizeServerUrl,
} = require("../desktop/url-utils.cjs");

test("desktop server setup accepts HTTPS origins and local development only", () => {
  assert.equal(
    normalizeServerUrl("https://studio.example.org/"),
    "https://studio.example.org",
  );
  assert.equal(
    normalizeServerUrl("http://localhost:8787"),
    "http://localhost:8787",
  );
  assert.equal(
    normalizeServerUrl("http://127.0.0.1:8787/"),
    "http://127.0.0.1:8787",
  );
  assert.throws(() => normalizeServerUrl("http://studio.example.org"), /HTTPS/);
  assert.throws(() => normalizeServerUrl("file:///C:/app"), /HTTPS/);
  assert.throws(
    () => normalizeServerUrl("https://studio.example.org/login"),
    /ریشه/,
  );
  assert.throws(
    () => normalizeServerUrl("https://user:secret@studio.example.org"),
    /ریشه/,
  );
});

test("desktop only opens the product after core web services pass health", () => {
  assert.equal(
    isServerReady({
      authConfigured: true,
      databaseReady: true,
      storageConfigured: true,
    }),
    true,
  );
  assert.equal(
    isServerReady({
      authConfigured: true,
      databaseReady: true,
      storageConfigured: true,
      modelConfigured: false,
    }),
    true,
  );
  assert.equal(
    isServerReady({
      authConfigured: true,
      databaseReady: true,
      storageConfigured: false,
    }),
    false,
  );
  assert.equal(isServerReady(null), false);
});
