import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

const emptyState = () => ({
  version: 1,
  projects: [],
  assets: [],
  users: [],
  providers: [],
  usage: [],
  activeProviderId: null,
  activeImageProviderId: null,
});

export async function createLocalStore(root) {
  await mkdir(root, { recursive: true });
  const keyPath = join(root, "local-store.key");
  const statePath = join(root, "local-store.bin");
  const assetsPath = join(root, "assets");
  await mkdir(assetsPath, { recursive: true });
  let key;
  try {
    key = await readFile(keyPath);
    if (key.length !== 32) throw new Error("Local data key is invalid.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    key = randomBytes(32);
    await writeFile(keyPath, key, { mode: 0o600, flag: "wx" });
  }
  let state = emptyState();
  try {
    const packed = JSON.parse(await readFile(statePath, "utf8"));
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(packed.iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(packed.tag, "base64"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(packed.data, "base64")),
      decipher.final(),
    ]);
    const loaded = JSON.parse(plaintext.toString("utf8"));
    if (
      loaded.version !== 1 ||
      !Array.isArray(loaded.projects) ||
      !Array.isArray(loaded.assets)
    )
      throw new Error("Local data file has an unsupported format.");
    state = { ...emptyState(), ...loaded };
  } catch (error) {
    if (error.code !== "ENOENT")
      throw new Error(`دادهٔ محلی رمزگذاری‌شده خوانده نشد: ${error.message}`);
  }

  let writes = Promise.resolve();
  const save = () => {
    const snapshot = JSON.stringify(state);
    writes = writes
      .catch(() => {})
      .then(async () => {
        const iv = randomBytes(12);
        const cipher = createCipheriv("aes-256-gcm", key, iv);
        const ciphertext = Buffer.concat([
          cipher.update(snapshot, "utf8"),
          cipher.final(),
        ]);
        const packed = JSON.stringify({
          version: 1,
          iv: iv.toString("base64"),
          tag: cipher.getAuthTag().toString("base64"),
          data: ciphertext.toString("base64"),
        });
        const tempPath = `${statePath}.tmp`;
        await writeFile(tempPath, packed, { mode: 0o600 });
        await rename(tempPath, statePath);
      });
    return writes;
  };
  const assetPath = (id) => join(assetsPath, `${id}.asset`);
  return { state, save, assetPath, assetsPath, root };
}
