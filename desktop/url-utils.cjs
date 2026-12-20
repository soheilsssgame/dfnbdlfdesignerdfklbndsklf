function normalizeServerUrl(value) {
  let url;
  try {
    url = new URL(String(value || "").trim());
  } catch {
    throw new Error("نشانی سرور معتبر نیست.");
  }
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback)) {
    throw new Error(
      "برای سرور اینترنتی HTTPS لازم است؛ HTTP فقط برای localhost مجاز است.",
    );
  }
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "فقط نشانی ریشهٔ وب‌اپ را وارد کن؛ بدون مسیر، نام کاربری یا پارامتر.",
    );
  }
  return url.origin;
}

function isServerReady(health) {
  return Boolean(
    health &&
    health.authConfigured &&
    health.databaseReady &&
    health.storageConfigured,
  );
}

module.exports = { normalizeServerUrl, isServerReady };
