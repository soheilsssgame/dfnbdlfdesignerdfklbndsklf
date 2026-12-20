const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, Menu, ipcMain, net, shell } = require("electron");
const { isServerReady, normalizeServerUrl } = require("./url-utils.cjs");

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();

let setupWindow;
let appWindow;
let setupMessage = "";
const configFile = () => path.join(app.getPath("userData"), "server.json");

function readServerUrl() {
  const argument = process.argv.find((value) => value.startsWith("--app-url="));
  const candidate =
    argument?.slice("--app-url=".length) || process.env.ROLNEGAR_APP_URL;
  if (candidate) {
    try {
      return normalizeServerUrl(candidate);
    } catch {}
  }
  try {
    return normalizeServerUrl(
      JSON.parse(fs.readFileSync(configFile(), "utf8")).serverUrl,
    );
  } catch {
    return "";
  }
}

async function testServer(value) {
  let serverUrl;
  try {
    serverUrl = normalizeServerUrl(value);
  } catch (error) {
    return { ready: false, message: error.message };
  }
  try {
    const response = await net.fetch(`${serverUrl}/api/health`, {
      headers: { "cache-control": "no-store" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok)
      return {
        ready: false,
        message: `سرور پاسخ HTTP ${response.status} داد؛ مطمئن شو آدرس وب‌اپ درست است.`,
      };
    const health = await response.json();
    return {
      ready: isServerReady(health),
      message: isServerReady(health)
        ? "اتصال برقرار است؛ ورود سازمانی، پایگاه داده و فضای فایل آماده‌اند."
        : "سرور پاسخ می‌دهد، اما ورود، پایگاه داده یا فضای فایل هنوز آماده نیست.",
      checks: {
        auth: Boolean(health.authConfigured),
        database: Boolean(health.databaseReady),
        storage: Boolean(health.storageConfigured),
        ai: Boolean(health.modelConfigured),
      },
    };
  } catch (error) {
    return {
      ready: false,
      message:
        error.name === "TimeoutError"
          ? "مهلت اتصال تمام شد؛ آدرس عمومی، TLS و دسترسی شبکهٔ سرور را بررسی کن."
          : "به سرور وب وصل نشد؛ آدرس عمومی و دسترسی اینترنت را بررسی کن.",
      checks: { auth: false, database: false, storage: false, ai: false },
    };
  }
}

function showSetupWindow() {
  if (setupWindow && !setupWindow.isDestroyed()) {
    setupWindow.focus();
    return;
  }
  setupWindow = new BrowserWindow({
    width: 620,
    height: 760,
    minWidth: 480,
    minHeight: 640,
    title: "راه‌اندازی نقش‌نگار",
    autoHideMenuBar: true,
    backgroundColor: "#f5f6fb",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  setupWindow.loadFile(path.join(__dirname, "setup.html"));
  setupWindow.webContents.once("did-finish-load", () => {
    setupWindow.webContents.send("setup:initial", {
      serverUrl: readServerUrl(),
      message: setupMessage,
    });
  });
  setupWindow.on("closed", () => {
    setupWindow = undefined;
  });
}

function showAppWindow(serverUrl) {
  if (setupWindow && !setupWindow.isDestroyed()) setupWindow.close();
  if (appWindow && !appWindow.isDestroyed()) {
    const previousWindow = appWindow;
    appWindow = undefined;
    previousWindow.destroy();
  }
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
  window.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:" || parsed.hostname === "localhost")
        shell.openExternal(url);
    } catch {}
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, target) => {
    try {
      if (!["https:", "http:"].includes(new URL(target).protocol))
        event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });
  window.loadURL(serverUrl);
  window.on("closed", () => {
    if (appWindow === window) appWindow = undefined;
  });
}

function installMenu() {
  const template = [
    {
      label: "نقش‌نگار",
      submenu: [
        {
          label: "تنظیم نشانی سرور…",
          accelerator: "CmdOrCtrl+,",
          click: () => showSetupWindow(),
        },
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
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function assertSetupSender(event) {
  if (
    !setupWindow ||
    setupWindow.isDestroyed() ||
    event.sender !== setupWindow.webContents
  )
    throw new Error("درخواست تنظیمات مجاز نیست.");
}

ipcMain.handle("setup:initial-url", (event) => {
  assertSetupSender(event);
  return { serverUrl: readServerUrl(), message: setupMessage };
});
ipcMain.handle("setup:test-server", async (event, value) => {
  assertSetupSender(event);
  return testServer(value);
});
ipcMain.handle("setup:connect", async (event, value) => {
  assertSetupSender(event);
  const serverUrl = normalizeServerUrl(value);
  const result = await testServer(serverUrl);
  if (!result.ready) throw new Error(result.message);
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify({ serverUrl }, null, 2), {
    mode: 0o600,
  });
  showAppWindow(serverUrl);
  return { ready: true };
});

app.on("second-instance", () => {
  if (appWindow) appWindow.focus();
  else showSetupWindow();
});
app.whenReady().then(async () => {
  app.setAppUserModelId("com.rolenegar.studio");
  installMenu();
  const serverUrl = readServerUrl();
  if (serverUrl) {
    const result = await testServer(serverUrl);
    if (result.ready) return showAppWindow(serverUrl);
    setupMessage = result.message;
  }
  showSetupWindow();
});
app.on("activate", () => {
  if (!appWindow && !setupWindow) showSetupWindow();
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
