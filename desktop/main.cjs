const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const net = require("node:net");
const { spawn } = require("node:child_process");
const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  clipboard,
  shell,
  safeStorage,
  net: electronNet,
} = require("electron");

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();

let appWindow;
let backend;
let backendUrl = "";
let bootstrapPassword = "";
let firstRun = false;
const userData = () =>
  process.platform === "win32"
    ? path.join(app.getPath("home"), "AppData", "Local", "RoleNegarStudio")
    : path.join(app.getPath("userData"), "RoleNegarStudio");
const bootstrapFile = () => path.join(userData(), "admin-password.enc");
const dataDirectory = () => path.join(userData(), "data");
const startupErrorFile = () => path.join(userData(), "startup-error.txt");
function recordStartupError(error) {
  try {
    fs.mkdirSync(userData(), { recursive: true });
    fs.writeFileSync(
      startupErrorFile(),
      String(error?.stack || error?.message || error),
      { mode: 0o600 },
    );
  } catch {}
}

function getBootstrapPassword() {
  if (bootstrapPassword) return bootstrapPassword;
  fs.mkdirSync(userData(), { recursive: true });
  const file = bootstrapFile();
  if (!safeStorage.isEncryptionAvailable() && !app.isPackaged) {
    const developmentFile = path.join(userData(), "admin-password.dev");
    try {
      bootstrapPassword = fs.readFileSync(developmentFile, "utf8");
      return bootstrapPassword;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    firstRun = true;
    bootstrapPassword = crypto.randomBytes(24).toString("base64url");
    fs.writeFileSync(developmentFile, bootstrapPassword, {
      mode: 0o600,
      flag: "wx",
    });
    return bootstrapPassword;
  }
  if (!safeStorage.isEncryptionAvailable())
    throw new Error("مخزن امن ویندوز در دسترس نیست؛ اجرای مستقل متوقف شد.");
  try {
    bootstrapPassword = safeStorage.decryptString(fs.readFileSync(file));
  } catch (error) {
    if (error.code !== "ENOENT")
      throw new Error(
        `رمز مدیر محلی از مخزن امن ویندوز خوانده نشد: ${error.message}`,
      );
    firstRun = true;
    bootstrapPassword = crypto.randomBytes(24).toString("base64url");
    fs.writeFileSync(file, safeStorage.encryptString(bootstrapPassword), {
      mode: 0o600,
      flag: "wx",
    });
  }
  return bootstrapPassword;
}

async function choosePort() {
  const probe = net.createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

function serverScriptPath() {
  if (!app.isPackaged) return path.resolve(__dirname, "..", "server.mjs");
  return path.join(process.resourcesPath, "app.asar.unpacked", "server.mjs");
}

async function startBackend() {
  try {
    fs.unlinkSync(startupErrorFile());
  } catch {}
  const port = await choosePort();
  backendUrl = `http://127.0.0.1:${port}`;
  const script = serverScriptPath();
  if (!fs.existsSync(script))
    throw new Error("فایل‌های backend همراه برنامه نصب نشده‌اند.");
  fs.mkdirSync(dataDirectory(), { recursive: true });
  backend = spawn(process.execPath, [script], {
    cwd: path.dirname(script),
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      ROLNEGAR_DESKTOP_LOCAL: "true",
      ROLNEGAR_DATA_DIR: dataDirectory(),
      ADMIN_PASSWORD: getBootstrapPassword(),
      API_HOST: "127.0.0.1",
      API_PORT: String(port),
      APP_BASE_URL: backendUrl,
      NODE_ENV: "production",
      DATABASE_URL: "",
      OIDC_ISSUER: "",
      OIDC_CLIENT_ID: "",
      OIDC_CLIENT_SECRET: "",
      OIDC_WORKSPACE_CLAIM: "",
      WORKSPACE_ID: "",
      S3_ENDPOINT: "",
      S3_ACCESS_KEY: "",
      S3_SECRET_KEY: "",
      S3_BUCKET: "",
      AI_API_KEY: "",
      AI_MODEL: "",
      AI_BASE_URL: "",
      AI_PROVIDER_NAME: "",
      DEMO_PASSWORD: "",
    },
  });
  backend.once("error", (error) => {
    recordStartupError(error);
    if (!appWindow)
      showStartupError(`راه‌اندازی backend ناموفق بود: ${error.message}`);
  });
  backend.once("exit", (code) => {
    recordStartupError(
      new Error(`Backend child exited with code ${code ?? "unknown"}.`),
    );
    try {
      fs.unlinkSync(path.join(userData(), "backend-ready.json"));
    } catch {}
    if (appWindow && !appWindow.isDestroyed()) {
      appWindow.close();
      appWindow = undefined;
      showStartupError(
        `سرویس محلی متوقف شد (${code ?? "بدون کد خروج"}). برنامه را دوباره اجرا کن.`,
      );
    }
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (backend.exitCode !== null)
      throw new Error("سرویس محلی پیش از آماده‌شدن متوقف شد.");
    try {
      const response = await electronNet.fetch(`${backendUrl}/api/health`, {
        signal: AbortSignal.timeout(700),
      });
      if (response.ok) {
        const health = await response.json();
        if (health.localLoginEnabled && health.storageConfigured) {
          fs.writeFileSync(
            path.join(userData(), "backend-ready.json"),
            JSON.stringify({
              url: backendUrl,
              readyAt: new Date().toISOString(),
            }),
            { mode: 0o600 },
          );
          return backendUrl;
        }
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("سرویس محلی در زمان مجاز آماده نشد.");
}

function showStartupError(message) {
  const window = new BrowserWindow({
    width: 560,
    height: 440,
    minWidth: 460,
    minHeight: 360,
    title: "راه‌اندازی نقش‌نگار",
    autoHideMenuBar: true,
    backgroundColor: "#f5f6fb",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const escaped = String(message).replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
  window.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>راه‌اندازی ناموفق</title><body style="font:16px Segoe UI,Tahoma,sans-serif;background:#f5f6fb;color:#253044;padding:38px;line-height:1.9"><h1>نقش‌نگار اجرا نشد</h1><p>${escaped}</p><p>فایل‌های پروژه و تنظیمات محلی در پوشهٔ دادهٔ کاربر ویندوز باقی می‌مانند.</p></body></html>`)}`,
  );
}

async function showBootstrapNotice() {
  if (!firstRun) return;
  const result = await dialog.showMessageBox({
    type: "info",
    title: "رمز آغازین مدیر محلی",
    message: "حساب مدیر این دستگاه ساخته شد.",
    detail: `نام کاربری: admin\nرمز آغازین: ${bootstrapPassword}\n\nاین رمز فقط اکنون نمایش داده می‌شود. آن را در محل امن نگه‌دار؛ نقش‌نگار آن را به‌صورت رمزگذاری‌شده در مخزن امن ویندوز نگه می‌دارد.`,
    buttons: ["کپی رمز", "ادامه"],
    defaultId: 1,
    cancelId: 1,
  });
  if (result.response === 0) clipboard.writeText(bootstrapPassword);
  firstRun = false;
}

function showAppWindow(url) {
  if (appWindow && !appWindow.isDestroyed()) appWindow.close();
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 900,
    minHeight: 650,
    title: "نقش‌نگار",
    backgroundColor: "#f5f6fb",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  appWindow = window;
  window.webContents.setWindowOpenHandler(({ url: target }) => {
    try {
      if (new URL(target).protocol === "https:") shell.openExternal(target);
    } catch {}
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, target) => {
    if (target === url || target.startsWith(`${url}/`)) return;
    event.preventDefault();
    try {
      if (new URL(target).protocol === "https:") shell.openExternal(target);
    } catch {}
  });
  window.loadURL(url);
  window.on("closed", () => {
    if (appWindow === window) appWindow = undefined;
  });
}

function showInitialPassword() {
  if (!bootstrapPassword) return;
  dialog
    .showMessageBox({
      type: "info",
      title: "حساب مدیر محلی",
      message: "رمز آغازین مدیر این دستگاه",
      detail: `نام کاربری: admin\nرمز: ${bootstrapPassword}`,
      buttons: ["کپی رمز", "بستن"],
      defaultId: 1,
      cancelId: 1,
    })
    .then(({ response }) => {
      if (response === 0) clipboard.writeText(bootstrapPassword);
    });
}

function installMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "نقش‌نگار",
        submenu: [
          { label: "نمایش رمز آغازین مدیر", click: showInitialPassword },
          { type: "separator" },
          { role: "quit", label: "خروج" },
        ],
      },
      {
        label: "نمایش",
        submenu: [
          { role: "reload", label: "بارگذاری دوباره" },
          { role: "togglefullscreen", label: "تمام‌صفحه" },
        ],
      },
    ]),
  );
}

app.on("second-instance", () => {
  if (appWindow) appWindow.focus();
});
app.whenReady().then(async () => {
  app.setAppUserModelId("com.rolenegar.studio");
  installMenu();
  try {
    getBootstrapPassword();
    const url = await startBackend();
    await showBootstrapNotice();
    showAppWindow(url);
  } catch (error) {
    recordStartupError(error);
    showStartupError(error.message || "راه‌اندازی سرویس محلی ناموفق بود.");
  }
});
app.on("activate", () => {
  if (!appWindow && backendUrl) showAppWindow(backendUrl);
});
app.on("before-quit", () => {
  try {
    fs.unlinkSync(path.join(userData(), "backend-ready.json"));
  } catch {}
  if (backend && backend.exitCode === null) backend.kill();
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
