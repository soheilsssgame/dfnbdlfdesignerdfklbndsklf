const form = document.getElementById("connect-form");
const serverInput = document.getElementById("server-url");
const testButton = document.getElementById("test-button");
const connectButton = document.getElementById("connect-button");
const resultBox = document.getElementById("result");
const resultTitle = document.getElementById("result-title");
const resultMessage = document.getElementById("result-message");
const checksList = document.getElementById("checks");
const startupMessage = document.getElementById("startup-message");
let readyUrl = "";

const checkNames = {
  auth: "ورود سازمانی",
  database: "پایگاه داده",
  storage: "فضای فایل",
  ai: "مدل تولید (اختیاری)",
};

function resetResult() {
  readyUrl = "";
  connectButton.disabled = true;
  resultBox.hidden = true;
}

function showResult(result) {
  resultBox.hidden = false;
  resultBox.dataset.ready = String(result.ready);
  resultTitle.textContent = result.ready
    ? "سرور آماده است"
    : "اتصال هنوز آماده نیست";
  resultMessage.textContent = result.message;
  checksList.replaceChildren();
  for (const [key, label] of Object.entries(checkNames)) {
    if (!result.checks || typeof result.checks[key] !== "boolean") continue;
    const item = document.createElement("li");
    item.textContent = `${label}: ${result.checks[key] ? "آماده" : key === "ai" ? "فعال نیست" : "تنظیم نیست"}`;
    item.dataset.ok = String(result.checks[key]);
    checksList.append(item);
  }
}

serverInput.addEventListener("input", resetResult);
testButton.addEventListener("click", async () => {
  resetResult();
  testButton.disabled = true;
  testButton.textContent = "در حال بررسی…";
  try {
    const result = await window.roleNegarSetup.testServer(serverInput.value);
    showResult(result);
    if (result.ready) {
      readyUrl = serverInput.value.trim();
      connectButton.disabled = false;
    }
  } catch (error) {
    showResult({ ready: false, message: error.message });
  } finally {
    testButton.disabled = false;
    testButton.textContent = "آزمون اتصال";
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!readyUrl || connectButton.disabled) return;
  connectButton.disabled = true;
  connectButton.textContent = "در حال اتصال…";
  try {
    await window.roleNegarSetup.connect(readyUrl);
  } catch (error) {
    showResult({ ready: false, message: error.message });
    connectButton.disabled = false;
  } finally {
    connectButton.textContent = "اتصال و ادامه";
  }
});

window.roleNegarSetup.onInitial(({ serverUrl, message }) => {
  if (serverUrl) serverInput.value = serverUrl;
  if (message) {
    startupMessage.hidden = false;
    startupMessage.textContent = message;
  }
});
