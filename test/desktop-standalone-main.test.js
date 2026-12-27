import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("standalone Electron startup defines and opens its main window", async () => {
  const main = await readFile(resolve(root, "desktop/main.cjs"), "utf8");
  assert.match(main, /function showAppWindow\(url\)\s*\{/);
  assert.match(
    main,
    /const url = await startBackend\(\);\s*showAppWindow\(url\);/,
  );
  assert.match(main, /window-loaded\.json/);
});
