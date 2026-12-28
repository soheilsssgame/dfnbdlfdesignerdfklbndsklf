import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { buildApprovedDesignMemory } from "../approved-design-memory.mjs";
import { DEFAULT_DESIGN_INSTRUCTION } from "../shared/design-brief.mjs";
import InfographicPreview from "./InfographicPreview.jsx";
import {
  AlignRight,
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronLeft,
  ClipboardList,
  FileText,
  Image,
  LoaderCircle,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound,
  ArrowLeft,
  LogOut,
  MessageSquareText,
  Paperclip,
  Plus,
  Redo2,
  Send,
  ShieldCheck,
  Sparkles,
  Undo2,
  WandSparkles,
  X,
} from "lucide-react";
import "./style.css";
import "./review.css";
import "./preview.css";
import "./chat.css";
import "./chat-grounding.css";
import "./brand.css";
import "./workspace-polish.css";
import {
  brandTokens,
  buildBrandedHtml,
  buildBrandedText,
} from "./documentExport.js";

const defaultDesign = {
  name: "",
  tagline: "",
  tone: "حرفه‌ای و صمیمی",
  notes: "",
  colors: [
    { id: "primary", name: "رنگ اصلی", value: "#273975" },
    { id: "secondary", name: "بنفش همراه", value: "#7967D8" },
    { id: "accent", name: "رنگ تأکیدی", value: "#E5A865" },
    { id: "surface", name: "پس‌زمینه", value: "#EFF2FC" },
    { id: "ink", name: "متن اصلی", value: "#252B40" },
  ],
};

function applyPdfTemplatePalette(design, extractedText) {
  const match = extractedText?.match(/\[rolenegar-template-style:(\{.*\})\]/);
  if (!match) return design;
  try {
    const profile = JSON.parse(match[1]);
    if (
      ![profile.background, profile.primary, profile.accent].every((color) =>
        /^#[0-9A-F]{6}$/i.test(color || ""),
      )
    )
      return design;
    const base = design || defaultDesign;
    const values = {
      primary: profile.primary,
      secondary: profile.primary,
      accent: profile.accent,
      surface: profile.background,
      ink: "#26332B",
    };
    return {
      ...base,
      colors: defaultDesign.colors.map((color) => ({
        ...color,
        value:
          values[color.id] ||
          base.colors?.find((item) => item.id === color.id)?.value ||
          color.value,
      })),
    };
  } catch {
    return design;
  }
}
function projectPayload(project) {
  return {
    title: project.title,
    docTitle: project.docTitle,
    subtitle: project.subtitle,
    content: project.content,
    design: project.design,
    outputFormat: project.outputFormat,
    messages: project.messages || [],
  };
}
function projectSignature(project) {
  return JSON.stringify(projectPayload(project));
}
function apiFailure(message, status = 500) {
  return Object.assign(new Error(message), { status });
}

function App() {
  const [projects, setProjects] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [session, setSession] = useState(null);
  const [csrfToken, setCsrfToken] = useState("");
  const [authPhase, setAuthPhase] = useState("loading");
  const [authMessage, setAuthMessage] = useState("");
  const [health, setHealth] = useState(null);
  const [demoMode, setDemoMode] = useState(false);
  const [section, setSection] = useState("chat");
  const [editorMode, setEditorMode] = useState("preview");
  const [prompt, setPrompt] = useState("");
  const active = projects.find((project) => project.id === activeId) || null;
  const messages = active?.messages || [];
  const projectBaseline = useRef(new Map());
  const saveTimers = useRef(new Map());
  const saveQueues = useRef(new Map());
  const [uploadRole, setUploadRole] = useState("template");
  const [showExport, setShowExport] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [history, setHistory] = useState([]);
  const [future, setFuture] = useState([]);
  const [busy, setBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState({
    available: false,
    visionEnabled: false,
    storageConfigured: false,
    provider: "OpenAI-compatible",
  });
  const [pendingEdit, setPendingEdit] = useState(null);
  const [notice, setNotice] = useState("");
  const fileRef = useRef(null);
  const logoRef = useRef(null);
  const editorRef = useRef(null);
  const editorHistoryTimer = useRef(null);

  const requestApi = async (
    path,
    { method = "GET", body, headers = {} } = {},
  ) => {
    const requestHeaders = { ...headers };
    const safeMethod = ["GET", "HEAD", "OPTIONS"].includes(
      method.toUpperCase(),
    );
    if (demoMode && !safeMethod)
      throw apiFailure(
        "حالت پیش‌نمایش محلی اجازهٔ تغییر یا ذخیرهٔ داده را نمی‌دهد.",
        403,
      );
    if (!safeMethod && csrfToken) requestHeaders["x-csrf-token"] = csrfToken;
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    const isFile = typeof File !== "undefined" && body instanceof File;
    const isBlob = typeof Blob !== "undefined" && body instanceof Blob;
    if (
      body !== undefined &&
      !isForm &&
      !isFile &&
      !isBlob &&
      !requestHeaders["content-type"]
    )
      requestHeaders["content-type"] = "application/json";
    const response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: requestHeaders,
      body:
        body === undefined
          ? undefined
          : isForm || isFile || isBlob || typeof body === "string"
            ? body
            : JSON.stringify(body),
    });
    if (response.status === 204) return null;
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) {
      setSession(null);
      setAuthMessage("نشست ورود منقضی شده است؛ دوباره وارد شوید.");
      setAuthPhase("signed-out");
    }
    if (!response.ok)
      throw apiFailure(
        result.error || `درخواست ناموفق بود (HTTP ${response.status}).`,
        response.status,
      );
    return result;
  };

  useEffect(() => {
    let live = true;
    const bootstrap = async () => {
      try {
        const [healthResponse, sessionResponse] = await Promise.all([
          fetch("/api/health", { cache: "no-store" }),
          fetch("/api/auth/session", {
            credentials: "same-origin",
            cache: "no-store",
          }),
        ]);
        const healthData = await healthResponse.json();
        const authData = await sessionResponse.json();
        if (!live) return;
        setHealth(healthData);
        setAiStatus({
          available: healthData.modelConfigured,
          visionEnabled: healthData.visionEnabled,
          storageConfigured: healthData.storageConfigured,
          provider: healthData.provider,
          model: healthData.model,
          imageAvailable: healthData.imageModelConfigured,
          imageProvider: healthData.imageProvider,
        });
        if (!authData.authenticated) {
          setAuthMessage(
            authData.loginEnabled
              ? "برای استفاده با حساب سازمانی وارد شوید."
              : "سرویس ورود، پایگاه داده یا فضای کاری هنوز پیکربندی نشده است.",
          );
          setAuthPhase(authData.loginEnabled ? "signed-out" : "setup-required");
          return;
        }
        setSession(authData);
        setCsrfToken(authData.csrfToken);
        if (authData.role === "admin" && authData.local) {
          setAuthPhase("admin");
          return;
        }
        if (authData.local && !healthData.localMode) {
          setDemoMode(true);
          projectBaseline.current.clear();
          setProjects([]);
          setActiveId(null);
          setAuthPhase("ready");
          return;
        }
        const projectResponse = await fetch("/api/projects", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const projectData = await projectResponse.json();
        if (!projectResponse.ok)
          throw apiFailure(
            projectData.error || "بارگذاری پروژه‌ها انجام نشد.",
            projectResponse.status,
          );
        const loaded = projectData.projects || [];
        projectBaseline.current = new Map(
          loaded.map((project) => [project.id, projectSignature(project)]),
        );
        setProjects(loaded);
        setActiveId(loaded[0]?.id || null);
        setAuthPhase("ready");
      } catch (error) {
        if (!live) return;
        setAuthMessage(error.message || "اتصال به سرویس سازمانی برقرار نشد.");
        setAuthPhase("service-error");
      }
    };
    bootstrap();
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    const check = async () => {
      try {
        const response = await fetch("/api/health", { cache: "no-store" });
        if (!response.ok) return;
        const status = await response.json();
        if (live) {
          setHealth(status);
          setAiStatus({
            available: status.modelConfigured,
            visionEnabled: status.visionEnabled,
            storageConfigured: status.storageConfigured,
            provider: status.provider,
            model: status.model,
            imageAvailable: status.imageModelConfigured,
            imageProvider: status.imageProvider,
          });
        }
      } catch {}
    };
    const timer = setInterval(check, 15000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  const persistProject = (project) => {
    if (demoMode || session?.role === "viewer") return Promise.resolve();
    const signature = projectSignature(project);
    clearTimeout(saveTimers.current.get(project.id));
    saveTimers.current.delete(project.id);
    const previous = saveQueues.current.get(project.id) || Promise.resolve();
    let queued;
    queued = previous
      .catch(() => {})
      .then(async () => {
        if (projectBaseline.current.get(project.id) === signature) return;
        setSaving(true);
        await requestApi(`/api/projects/${project.id}`, {
          method: "PATCH",
          body: projectPayload(project),
        });
        projectBaseline.current.set(project.id, signature);
        setSaveError(false);
      })
      .catch((error) => {
        setSaveError(true);
        setNotice(`ذخیره‌سازی در سرور ناموفق بود: ${error.message}`);
        throw error;
      })
      .finally(() => {
        if (saveQueues.current.get(project.id) === queued)
          saveQueues.current.delete(project.id);
        setSaving(saveTimers.current.size > 0 || saveQueues.current.size > 0);
      });
    saveQueues.current.set(project.id, queued);
    return queued;
  };

  useEffect(() => {
    if (authPhase !== "ready" || demoMode || session?.role === "viewer") return;
    for (const project of projects) {
      if (projectBaseline.current.get(project.id) === projectSignature(project))
        continue;
      clearTimeout(saveTimers.current.get(project.id));
      const timer = setTimeout(() => {
        saveTimers.current.delete(project.id);
        persistProject(project).catch(() => {});
      }, 500);
      saveTimers.current.set(project.id, timer);
    }
  }, [projects, authPhase, demoMode, session?.role]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const patch = (updates, track = false) => {
    if (!active || session?.role === "viewer") return;
    if (track)
      setHistory((previous) => [...previous.slice(-19), { ...active }]);
    setFuture([]);
    setProjects((previous) =>
      previous.map((project) =>
        project.id === activeId
          ? { ...project, ...updates, updatedAt: Date.now() }
          : project,
      ),
    );
  };
  const setMessages = (update) => {
    if (!activeId || session?.role === "viewer") return;
    setProjects((previous) =>
      previous.map((project) => {
        if (project.id !== activeId) return project;
        const current = project.messages || [];
        return {
          ...project,
          messages: typeof update === "function" ? update(current) : update,
          updatedAt: Date.now(),
        };
      }),
    );
  };
  const changeActive = (id) => {
    clearTimeout(editorHistoryTimer.current);
    editorHistoryTimer.current = null;
    setPendingEdit(null);
    setActiveId(id);
    setPrompt("");
    setSection("chat");
    setHistory([]);
    setFuture([]);
  };
  const deleteProject = async (id) => {
    if (session.role === "viewer") return;
    const target = projects.find((project) => project.id === id);
    if (
      !target ||
      !window.confirm(
        `گفتگوی «${target.title}» و فایل‌های آن برای تمام اعضای فضای کاری حذف شود؟`,
      )
    )
      return;
    try {
      clearTimeout(saveTimers.current.get(id));
      saveTimers.current.delete(id);
      await (saveQueues.current.get(id) || Promise.resolve()).catch(() => {});
      await requestApi(`/api/projects/${id}`, { method: "DELETE" });
      projectBaseline.current.delete(id);
      const remaining = projects.filter((project) => project.id !== id);
      setProjects(remaining);
      if (activeId === id) setActiveId(remaining[0]?.id || null);
      setPendingEdit(null);
      setPrompt("");
      setSection("chat");
      setHistory([]);
      setFuture([]);
      setNotice("پروژه و فایل‌های پیوست‌شده از فضای کاری حذف شدند.");
    } catch (error) {
      setNotice(`حذف انجام نشد: ${error.message}`);
    }
  };
  const newProject = async () => {
    if (session.role === "viewer") return;
    try {
      const result = await requestApi("/api/projects", {
        method: "POST",
        body: {
          title: "گفتگوی جدید",
          design: defaultDesign,
          outputFormat: "docx",
        },
      });
      const project = result.project;
      projectBaseline.current.set(project.id, projectSignature(project));
      setProjects((previous) => [project, ...previous]);
      setPendingEdit(null);
      setActiveId(project.id);
      setPrompt("");
      setSection("chat");
      setHistory([]);
      setFuture([]);
    } catch (error) {
      setNotice(`ساخت پروژه انجام نشد: ${error.message}`);
    }
  };
  const undo = () => {
    if (!history.length) return;
    setFuture((prev) => [...prev, { ...active }]);
    const last = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setProjects((prev) =>
      prev.map((p) =>
        p.id === activeId ? { ...last, updatedAt: Date.now() } : p,
      ),
    );
  };
  const redo = () => {
    if (!future.length) return;
    setHistory((prev) => [...prev, { ...active }]);
    const last = future[future.length - 1];
    setFuture(future.slice(0, -1));
    setProjects((prev) =>
      prev.map((p) =>
        p.id === activeId ? { ...last, updatedAt: Date.now() } : p,
      ),
    );
  };
  const acceptPending = () => {
    if (!pendingEdit || pendingEdit.projectId !== activeId) {
      setPendingEdit(null);
      return;
    }
    setHistory((prev) => [...prev.slice(-19), { ...active }]);
    setFuture([]);
    const approvedDesign = {
      ...(pendingEdit.nextDesign || active.design || defaultDesign),
    };
    delete approvedDesign.approvedDesignMemory;
    approvedDesign.approvedDesignMemory = buildApprovedDesignMemory(
      pendingEdit.next,
      approvedDesign,
      active.outputFormat,
    );
    patch({
      content: pendingEdit.next,
      design: approvedDesign,
    });
    setPendingEdit(null);
    setMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        text: "تغییر پذیرفته شد، به سند اعمال شد و ساختار و هویت بصری همین نسخه به‌عنوان الگوی تأییدشدهٔ این پروژه ذخیره شد. در صورت نیاز می‌توانی آن را واگرد کنی.",
      },
    ]);
  };
  const rejectPending = () => {
    setPendingEdit(null);
    setMessages((prev) => [
      ...prev,
      { role: "assistant", text: "پیشنهاد رد شد؛ متن سند تغییری نکرد." },
    ]);
  };
  const handleUpload = async (
    files,
    role = uploadRole,
    targetProjectId = active?.id,
  ) => {
    const uploadProject = projects.find(
      (project) => project.id === targetProjectId,
    );
    if (!uploadProject || session.role === "viewer") return [];
    const uploadedAssets = [];
    for (const file of [...(files || [])]) {
      let reservedAssetId = "";
      try {
        const mediaType = file.type || "application/octet-stream";
        const reservation = await requestApi(
          `/api/projects/${uploadProject.id}/assets`,
          {
            method: "POST",
            body: { name: file.name, size: file.size, type: mediaType, role },
          },
        );
        reservedAssetId = reservation.asset.id;
        const result = await requestApi(
          `/api/assets/${reservation.asset.id}/content`,
          {
            method: "PUT",
            body: file,
            headers: { "content-type": mediaType },
          },
        );
        const asset = result.asset;
        uploadedAssets.push(asset);
        if (
          asset.role === "logo" &&
          uploadProject.logoAssetId &&
          uploadProject.logoAssetId !== asset.id
        ) {
          try {
            await requestApi(`/api/assets/${uploadProject.logoAssetId}`, {
              method: "DELETE",
            });
          } catch {}
        }
        setProjects((previous) =>
          previous.map((project) => {
            if (project.id !== uploadProject.id) return project;
            if (asset.role === "logo")
              return {
                ...project,
                logoAssetId: asset.id,
                logo: `/api/assets/${asset.id}/content?inline=1`,
                logoName: asset.name,
              };
            return {
              ...project,
              design:
                asset.role === "template"
                  ? applyPdfTemplatePalette(project.design, asset.extractedText)
                  : project.design,
              references: [
                ...(project.references || []).filter(
                  (reference) => reference.id !== asset.id,
                ),
                asset,
              ],
              updatedAt: Date.now(),
            };
          }),
        );
        const statusMessage =
          {
            "template-ready":
              "ساختار عنوان‌ها، فهرست‌ها و جدول‌های الگو استخراج شد.",
            "text-ready":
              "متن قابل‌خواندن استخراج و برای درخواست‌های بعدی ذخیره شد.",
            "vision-ready": aiStatus.visionEnabled
              ? "تصویر ذخیره شد و برای تحلیل بصری به مدل ارسال می‌شود."
              : "تصویر ذخیره شد؛ برای اینکه مدل آن را ببیند، مدیر باید تحلیل تصویری را در سرور فعال کند.",
            "ocr-unavailable":
              "فایل ذخیره شد، اما موتور OCR در دسترس نیست؛ متن اسکن‌شده استخراج نشد.",
            unsupported:
              "فایل ذخیره شد، اما متن یا layout از این قالب استخراج نمی‌شود.",
            failed: "فایل ذخیره شد، اما استخراج ساختار آن شکست خورد.",
          }[asset.processingStatus] || "فایل در فضای امن پروژه ذخیره شد.";
        const styleNotice =
          asset.role === "template" &&
          asset.extractedText?.includes("[rolenegar-template-style:")
            ? " رنگ و بعضی هندسه‌های صفحه اندازه‌گیری شد؛ این به‌تنهایی تحلیل کامل طرح نیست."
            : "";
        const visionNotice =
          asset.role === "template" &&
          !aiStatus.visionEnabled &&
          /\.(?:pdf|docx|png|jpe?g)$/i.test(asset.name)
            ? " برای بازخوانی کامل صفحه‌ها، ستون‌بندی، تایپوگرافی، فاصله‌ها و عناصر تصویری، مدیر باید AI_VISION_ENABLED و مدل vision-compatible را تنظیم کند؛ تولیدِ مبتنی بر این مرجع تا آن زمان متوقف می‌شود."
            : "";
        setNotice(
          `«${asset.name}»: ${statusMessage}${styleNotice}${visionNotice}`,
        );
      } catch (error) {
        if (reservedAssetId) {
          try {
            await requestApi(`/api/assets/${reservedAssetId}`, {
              method: "DELETE",
            });
          } catch {}
        }
        setNotice(`بارگذاری «${file.name}» ناموفق بود: ${error.message}`);
      }
    }
    return uploadedAssets;
  };
  const handleLogoUpload = async (file) => {
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setNotice("حجم فایل لوگو نباید بیشتر از ۱ مگابایت باشد.");
      return;
    }
    if (!["image/png", "image/jpeg"].includes(file.type)) {
      setNotice("فرمت لوگو باید PNG یا JPEG باشد.");
      return;
    }
    await handleUpload([file], "logo");
  };
  const removeAsset = async (id) => {
    if (!id || session.role === "viewer") return;
    try {
      await requestApi(`/api/assets/${id}`, { method: "DELETE" });
      setProjects((previous) =>
        previous.map((project) => {
          if (project.id !== activeId) return project;
          if (project.logoAssetId === id)
            return { ...project, logoAssetId: "", logo: "", logoName: "" };
          return {
            ...project,
            references: (project.references || []).filter(
              (asset) => asset.id !== id,
            ),
          };
        }),
      );
      setNotice("فایل از پروژه حذف شد.");
    } catch (error) {
      setNotice(`حذف فایل انجام نشد: ${error.message}`);
    }
  };
  const applyPrompt = async (mode = "design", suppliedInstruction = "") => {
    if (session.role === "viewer") return;
    const ask = String(suppliedInstruction || prompt).trim();
    if (!ask || busy || pendingEdit || !active) return;
    const visualTemplate = (active.references || []).find(
      (asset) =>
        asset.role === "template" &&
        /\.(?:pdf|png|jpe?g)$/i.test(asset.name || ""),
    );
    if (
      mode === "design" &&
      visualTemplate &&
      (!aiStatus.visionEnabled || !aiStatus.storageConfigured)
    ) {
      setNotice(
        "برای اینکه طراحی واقعاً بر اساس همهٔ ویژگی‌های قالب مرجع باشد، تحلیل تصویر باید در سرور فعال، فضای فایل امن پیکربندی و مدل vision-compatible تنظیم شود. از این مرجع بدون دیدن صفحه‌ها خروجی نمی‌سازم تا فقط رنگ‌ها یا یک قالب عمومی جای آن را نگیرد.",
      );
      return;
    }
    if (!aiStatus.available) {
      setNotice(
        "سرویس مدل پیکربندی نشده است؛ مدیر سامانه باید اتصال امن provider را فعال کند.",
      );
      return;
    }
    const original = active.content || "";
    const userMessage = { role: "user", text: ask };
    const title =
      !original.trim() && active.docTitle === "گفتگوی جدید"
        ? ask.length > 32
          ? `${ask.slice(0, 29)}…`
          : ask
        : active.docTitle;
    const projectForRequest = {
      ...active,
      title: title === active.docTitle ? active.title : title,
      docTitle: title,
      messages: [...messages, userMessage],
    };
    setProjects((previous) =>
      previous.map((project) =>
        project.id === activeId ? projectForRequest : project,
      ),
    );
    setPrompt("");
    setBusy(true);
    try {
      const payload = projectPayload(projectForRequest);
      await requestApi(`/api/projects/${activeId}`, {
        method: "PATCH",
        body: payload,
      });
      projectBaseline.current.set(activeId, JSON.stringify(payload));
      if (mode === "ask") {
        const result = await requestApi("/api/answer", {
          method: "POST",
          body: { projectId: activeId, question: ask },
        });
        setMessages((previous) => [
          ...previous,
          {
            role: "assistant",
            text: result.answer,
            sources: result.sources || [],
            grounded: Boolean(result.grounded),
          },
        ]);
        return;
      }
      const result = await requestApi("/api/generate", {
        method: "POST",
        body: { projectId: activeId, instruction: ask },
      });
      if (Array.isArray(result.questions) && result.questions.length) {
        setMessages((previous) => [
          ...previous,
          {
            role: "assistant",
            text: `برای اینکه طراحی را بر اساس نیاز واقعی بسازم، لطفاً به این سؤال‌ها جواب بده:\n${result.questions
              .slice(0, 3)
              .map((question, index) => `${index + 1}. ${question}`)
              .join("\n")}`,
          },
        ]);
        return;
      }
      const next = result.content;
      const nextDesign = result.design || null;
      const source = result.provider || aiStatus.provider;
      const designChanged = Boolean(
        nextDesign &&
        JSON.stringify(nextDesign) !==
          JSON.stringify(active.design || defaultDesign),
      );
      if (next.trim() === original.trim() && !designChanged) {
        setMessages((previous) => [
          ...previous,
          {
            role: "assistant",
            text: `تغییر قابل اعمالی پیدا نشد (${source}). متن سند دست‌نخورده ماند.`,
          },
        ]);
      } else {
        setPendingEdit({
          original,
          next,
          source,
          nextDesign,
          originalDesign: active.design || defaultDesign,
          request: ask,
          projectId: activeId,
        });
        setMessages((previous) => [
          ...previous,
          {
            role: "assistant",
            text: designChanged
              ? `پیش‌نویس محتوا و پیشنهاد هویت بصری از ${source} آماده شد؛ برای اعمال هر دو، مقایسه و تأیید کن.`
              : `پیش‌نویس از ${source} آماده شد. پیش از اعمال، نسخهٔ فعلی و تغییر را مقایسه و تأیید کن.`,
          },
        ]);
      }
    } catch (error) {
      setMessages((previous) => [
        ...previous,
        { role: "assistant", text: `تولید انجام نشد: ${error.message}` },
      ]);
    } finally {
      setBusy(false);
    }
  };
  const generateImage = async (promptText) => {
    const imagePrompt = String(promptText || "").trim();
    if (!active || !imagePrompt) return;
    const imageProjectId = active.id;
    setBusy(true);
    try {
      const result = await requestApi("/api/image/generate", {
        method: "POST",
        body: { projectId: imageProjectId, prompt: imagePrompt },
      });
      const response = await fetch(result.dataUrl);
      const blob = await response.blob();
      const extension =
        blob.type === "image/jpeg"
          ? "jpg"
          : blob.type === "image/webp"
            ? "webp"
            : "png";
      const generatedFile = new File(
        [blob],
        `generated-image-${Date.now()}.${extension}`,
        { type: blob.type || "image/png" },
      );
      const [storedImage] = await handleUpload(
        [generatedFile],
        "reference",
        imageProjectId,
      );
      if (!storedImage)
        throw new Error("فایل تصویر تولید شد اما در پروژه ذخیره نشد.");
      setProjects((previous) =>
        previous.map((project) =>
          project.id === imageProjectId
            ? {
                ...project,
                messages: [
                  ...(project.messages || []),
                  { role: "user", text: `تولید تصویر: ${imagePrompt}` },
                  {
                    role: "assistant",
                    text: `تصویر با مدل ${result.model} تولید و در فایل‌های همین پروژه ذخیره شد.`,
                    imageAssetId: storedImage.id,
                  },
                ],
                updatedAt: Date.now(),
              }
            : project,
        ),
      );
      if (activeId === imageProjectId) setPrompt("");
      setNotice("تصویر تولید و به همین پروژه پیوست شد.");
    } catch (error) {
      setProjects((previous) =>
        previous.map((project) =>
          project.id === imageProjectId
            ? {
                ...project,
                messages: [
                  ...(project.messages || []),
                  {
                    role: "assistant",
                    text: `تولید تصویر انجام نشد: ${error.message}`,
                  },
                ],
                updatedAt: Date.now(),
              }
            : project,
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    try {
      if (session.role !== "viewer") {
        await Promise.all(
          projects.map((project) => persistProject(project).catch(() => {})),
        );
      }
      await requestApi("/api/auth/logout", { method: "POST" });
      setSession(null);
      setCsrfToken("");
      setProjects([]);
      setActiveId(null);
      projectBaseline.current.clear();
      setAuthPhase("signed-out");
    } catch (error) {
      setNotice(`خروج انجام نشد: ${error.message}`);
    }
  };
  const plainText = useMemo(
    () =>
      active ? buildBrandedText(active, active.design || defaultDesign) : "",
    [active],
  );
  const composeTemplateArtwork = async (
    artwork,
    lines,
    fontFamily = "",
    role = "cover",
    logoData = "",
    logoPosition = "top-right",
    logoScale = 0.14,
  ) => {
    if (!artwork?.dataUrl) return artwork;
    if (!Array.isArray(artwork.textSlots))
      artwork = { ...artwork, textSlots: [] };
    if (!artwork.textSlots.length && !(role === "cover" && logoData))
      return artwork;
    if (fontFamily) await document.fonts.load(`600 16px "${fontFamily}"`);
    const image = new window.Image();
    image.src = artwork.dataUrl;
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
    });
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    context.textAlign = "center";
    context.textBaseline = "top";
    context.direction = /[\u0600-\u08FF]/.test(lines.join(" ")) ? "rtl" : "ltr";
    const allSlots = [...artwork.textSlots];
    const slots =
      role === "closing"
        ? allSlots
            .filter((slot) => Number(slot.y) >= 30 && Number(slot.y) <= 75)
            .sort((a, b) => Number(a.y) - Number(b.y))
        : allSlots.sort(
            (a, b) => (Number(b.fontSizePt) || 0) - (Number(a.fontSizePt) || 0),
          );
    lines.forEach((value, index) => {
      const text = String(value || "").trim();
      if (!text) return;
      const slot = slots[index];
      const fallback = {
        x: 15,
        y: 47 + index * 7,
        width: 70,
        height: 5,
        fontSizePt: 16,
        color: "#FFFFFF",
      };
      const target = slot || fallback;
      const maxWidth =
        canvas.width * Math.max(0.1, Math.min(0.92, target.width / 100)) * 0.96;
      let size = Math.max(
        24,
        Math.min(160, (Number(target.fontSizePt) || 16) * artwork.scale),
      );
      context.fillStyle = /^#[\da-f]{6}$/i.test(target.color || "")
        ? target.color
        : "#FFFFFF";
      while (size > 18) {
        context.font = `600 ${size}px ${fontFamily ? `"${fontFamily}", ` : ""}sans-serif`;
        if (context.measureText(text).width <= maxWidth) break;
        size *= 0.92;
      }
      const x =
        (canvas.width * (Number(target.x) || 0)) / 100 +
        (canvas.width * (Number(target.width) || 70)) / 200;
      const y = (canvas.height * (Number(target.y) || 50)) / 100;
      context.fillText(text, x, y, maxWidth);
    });
    if (
      role === "cover" &&
      /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logoData)
    ) {
      try {
        const logo = new window.Image();
        logo.src = logoData;
        await new Promise((resolve, reject) => {
          logo.onload = resolve;
          logo.onerror = reject;
        });
        const scale = Math.max(0.08, Math.min(0.24, Number(logoScale) || 0.14));
        const maxWidth = canvas.width * scale;
        const maxHeight = canvas.height * 0.11;
        const ratio = Math.min(
          maxWidth / logo.naturalWidth,
          maxHeight / logo.naturalHeight,
        );
        const width = logo.naturalWidth * ratio;
        const height = logo.naturalHeight * ratio;
        const margin = canvas.width * 0.055;
        const left = logoPosition.endsWith("left")
          ? margin
          : logoPosition.endsWith("right")
            ? canvas.width - width - margin
            : (canvas.width - width) / 2;
        const top = logoPosition.startsWith("bottom")
          ? canvas.height - height - canvas.height * 0.06
          : canvas.height * 0.055;
        context.drawImage(logo, left, top, width, height);
      } catch {
        // A missing or invalid optional logo must not block document export.
      }
    }
    return { ...artwork, composedDataUrl: canvas.toDataURL("image/png") };
  };
  const loadTemplateArtwork = async (project, design, logoData = "") => {
    const pageMap = design?.templateProfile?.referencePages;
    if (!pageMap) return {};
    const template = project.references?.find(
      (asset) => asset.role === "template" && /\.pdf$/i.test(asset.name || ""),
    );
    if (!template?.id) return {};
    const pageFor = {
      cover: pageMap.coverPage,
      contents: pageMap.contentsPage,
      divider: pageMap.sectionDividerPage,
      body: pageMap.bodyPage,
      closing: pageMap.closingPage,
    };
    const templateArtwork = {};
    const contentSections = String(project.content || "").split(
      /(?=^#{1,3}\s+)/m,
    );
    const finalSection = contentSections.at(-1) || "";
    const finalHeading = finalSection.match(/^#{1,3}\s+(.+)$/m)?.[1]?.trim();
    const finalCopy = finalSection
      .split(/\r?\n/)
      .find((line) => line.trim() && !/^#{1,6}\s/.test(line))
      ?.replaceAll("**", "")
      .slice(0, 120);
    await Promise.all(
      Object.entries(pageFor).map(async ([role, page]) => {
        if (!Number.isInteger(page) || page < 1 || page > 200) return;
        try {
          let artwork = await requestApi(
            `/api/assets/${template.id}/preview?page=${page}&art=1`,
          );
          const lines =
            role === "cover"
              ? [
                  project.docTitle || project.title,
                  project.subtitle || design.name || design.tagline,
                ]
              : role === "closing"
                ? [finalHeading || "گام بعدی", finalCopy || design.tagline]
                : [];
          if (lines.some(Boolean))
            artwork = await composeTemplateArtwork(
              artwork,
              lines,
              design.font || "",
              role,
              logoData,
              design.templateProfile?.logoPosition || "top-right",
              design.templateProfile?.logoScale || 0.14,
            );
          templateArtwork[role] = artwork;
        } catch (error) {
          console.warn(
            `Could not load ${role} artwork:`,
            error?.message || error,
          );
        }
      }),
    );
    return Object.keys(templateArtwork).length ? { templateArtwork } : {};
  };
  const editContent = (value) => {
    if (!editorHistoryTimer.current) {
      setHistory((prev) => [...prev.slice(-19), { ...active }]);
      setFuture([]);
      editorHistoryTimer.current = setTimeout(() => {
        editorHistoryTimer.current = null;
      }, 900);
    }
    patch({ content: value });
  };
  const exportDocx = async () => {
    try {
      const [{ createWordDocument }, { Packer }] = await Promise.all([
        import("./wordExport.js"),
        import("docx"),
      ]);
      if (!active) return;
      const templateAsset = active.references?.find(
        (asset) => asset.role === "template" && asset.extractedText,
      );
      const resumeContent = /رزومه|نام\s*[:：]|خلاصه|سوابق شغلی|تجربه/i.test(
        `${active.docTitle || ""}\n${active.content || ""}`,
      );
      const referenceLooksLikeResume =
        /رزومه|سوابق شغلی|مهارت(?:های|‌های) تخصصی/i.test(
          templateAsset?.extractedText || "",
        );
      let templateProfile = null;
      const profileMatch = templateAsset?.extractedText?.match(
        /\[rolenegar-template-style:(\{.*\})\]/,
      );
      if (profileMatch) {
        try {
          templateProfile = {
            ...JSON.parse(profileMatch[1]),
            templateText: templateAsset.extractedText,
          };
        } catch {
          templateProfile = null;
        }
      }
      if (
        !templateProfile &&
        templateAsset &&
        resumeContent &&
        referenceLooksLikeResume
      ) {
        const colors = active.design?.colors || defaultDesign.colors;
        const color = (id, fallback) =>
          colors.find((item) => item.id === id)?.value || fallback;
        templateProfile = {
          source: "brand-fallback",
          background: color("surface", "#EFF2FC"),
          primary: color("primary", "#273975"),
          accent: color("accent", "#E5A865"),
          sidebarSide: "right",
          sidebarRatio: 0.36,
          templateText: templateAsset.extractedText,
        };
      }
      const logoData = await getLogoDataUrl(active);
      const baseDesign = active.design || defaultDesign;
      const activeDesign = {
        ...baseDesign,
        font: baseDesign.font,
        ...(await loadTemplateArtwork(active, baseDesign, logoData)),
      };
      const doc = await createWordDocument(
        active,
        logoData,
        active.logoName || "",
        activeDesign,
        templateProfile,
      );
      const blob = await Packer.toBlob(doc);
      downloadBlob(blob, `${safeName(active.docTitle)}.docx`);
      const resumeLayout = !!templateProfile && resumeContent;
      setNotice(
        resumeLayout && templateProfile.source === "brand-fallback"
          ? "قالب رزومه با چیدمان دو‌ستونه و رنگ‌های هویت همین گفتگو اعمال شد؛ برای تطبیق دقیق‌تر، قالب را پس از به‌روزرسانی دوباره بارگذاری کن."
          : resumeLayout
            ? "فایل Word با رنگ‌ها و ستون‌بندی استخراج‌شده از قالب مرجع آماده شد؛ متن و اجزای سند قابل ویرایش‌اند."
            : templateProfile
              ? "چیدمان چندصفحه‌ای و اجزای گرافیکی بر پایهٔ رنگ‌ها و ساختار قالب مرجع ساخته شد؛ متن سند قابل‌ویرایش است."
              : "چیدمان چندصفحه‌ای خلاقانه بر پایهٔ هویت بصری گفتگو ساخته شد؛ متن سند قابل‌ویرایش است.",
      );
      setShowExport(false);
    } catch (e) {
      console.error(e);
      setNotice("ساخت فایل Word با خطا روبه‌رو شد. دوباره تلاش کن.");
    }
  };
  const exportTxt = () => {
    downloadBlob(
      new Blob([plainText], { type: "text/plain;charset=utf-8" }),
      `${safeName(active.docTitle)}.txt`,
    );
    setShowExport(false);
  };
  const exportMarkdown = () => {
    downloadBlob(
      new Blob([active.content || ""], { type: "text/markdown;charset=utf-8" }),
      `${safeName(active.docTitle)}.md`,
    );
    setShowExport(false);
  };
  const exportJson = () => {
    const data = {
      title: active.docTitle,
      subtitle: active.subtitle,
      content: active.content,
      outputFormat: active.outputFormat,
      design: active.design,
    };
    downloadBlob(
      new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json;charset=utf-8",
      }),
      `${safeName(active.docTitle)}.json`,
    );
    setShowExport(false);
  };
  const exportCsv = () => {
    const rows = (active.content || "")
      .split(/\r?\n/)
      .filter((line) => line.trim().startsWith("|"))
      .map((line) =>
        line
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((cell) => cell.trim()),
      )
      .filter((row) => !row.every((cell) => /^:?-{2,}:?$/.test(cell)));
    const csv = rows
      .map((row) =>
        row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(","),
      )
      .join("\r\n");
    downloadBlob(
      new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }),
      `${safeName(active.docTitle)}.csv`,
    );
    setShowExport(false);
  };
  const exportXlsx = async () => {
    try {
      const { exportSpreadsheetXlsx } = await import("./spreadsheetExport.js");
      const blob = await exportSpreadsheetXlsx(active.docTitle, active.content);
      downloadBlob(blob, `${safeName(active.docTitle)}.xlsx`);
      setShowExport(false);
    } catch (error) {
      setNotice(`ساخت Excel انجام نشد: ${error.message}`);
    }
  };
  const exportPptx = async () => {
    try {
      const module = await import("pptxgenjs");
      const PptxGenJS = module.default || module;
      const pptx = new PptxGenJS();
      const design = active.design || defaultDesign;
      const logoData = await getLogoDataUrl(active);
      const activeDesign = {
        ...design,
        ...(await loadTemplateArtwork(active, design, logoData)),
      };
      const profile = activeDesign.templateProfile || {};
      const colors = brandTokens(activeDesign);
      const artwork = activeDesign.templateArtwork || {};
      const orientation = profile.pageOrientation;
      const slideWidth =
        orientation === "square"
          ? 10
          : orientation === "portrait"
            ? 7.5
            : 13.333;
      const slideHeight =
        orientation === "square" ? 10 : orientation === "portrait" ? 10 : 7.5;
      if (orientation === "square" || orientation === "portrait") {
        pptx.defineLayout({
          name: "CUSTOM_DESIGN",
          width: slideWidth,
          height: slideHeight,
        });
        pptx.layout = "CUSTOM_DESIGN";
      } else pptx.layout = "LAYOUT_WIDE";
      pptx.author = "نقش‌نگار";
      pptx.subject = active.subtitle || "";
      pptx.title = active.docTitle || "Presentation";
      pptx.theme = {
        headFontFace: active.design?.font || undefined,
        bodyFontFace: active.design?.font || undefined,
        lang: "fa-IR",
      };
      const sections = [];
      let current = { title: active.docTitle, lines: [] };
      for (const line of String(active.content || "").split(/\r?\n/)) {
        const heading = line.match(/^#{1,3}\s+(.+)$/);
        if (heading) {
          if (current.lines.length) sections.push(current);
          current = { title: heading[1], lines: [] };
        } else if (line.trim())
          current.lines.push(line.replace(/^[-*]\s+/, "• "));
      }
      if (current.lines.length) sections.push(current);
      const logoPosition = [
        "top-left",
        "top-right",
        "top-center",
        "bottom-left",
        "bottom-right",
      ].includes(profile.logoPosition)
        ? profile.logoPosition
        : "top-right";
      let logoSize = null;
      if (
        /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logoData || "")
      ) {
        const logoImage = new window.Image();
        logoImage.src = logoData;
        await new Promise((resolve, reject) => {
          logoImage.onload = resolve;
          logoImage.onerror = reject;
        });
        const scale = Math.min(
          1.25 / logoImage.naturalWidth,
          0.62 / logoImage.naturalHeight,
          1,
        );
        logoSize = {
          w: Math.max(0.12, logoImage.naturalWidth * scale),
          h: Math.max(0.12, logoImage.naturalHeight * scale),
        };
      }
      const addLogo = (slide, large = false) => {
        if (!logoData || !logoSize) return;
        const margin = large ? 0.55 : 0.48;
        const x = logoPosition.endsWith("left")
          ? margin
          : logoPosition.endsWith("right")
            ? slideWidth - logoSize.w - margin
            : (slideWidth - logoSize.w) / 2;
        const y = logoPosition.startsWith("bottom")
          ? slideHeight - logoSize.h - 0.45
          : large
            ? 0.55
            : 0.24;
        slide.addImage({
          data: logoData,
          x,
          y,
          w: logoSize.w,
          h: logoSize.h,
          altText: active.design?.name || active.logoName || "Brand logo",
        });
      };
      const addBackground = (slide, pageArtwork = null) => {
        if (pageArtwork?.dataUrl) {
          slide.addImage({
            data: pageArtwork.dataUrl,
            x: 0,
            y: 0,
            w: slideWidth,
            h: slideHeight,
          });
        } else {
          slide.background = { color: colors.primary.replace("#", "") };
          slide.addShape(pptx.ShapeType.rect, {
            x: 0,
            y: 0,
            w: slideWidth,
            h: slideHeight,
            line: { color: colors.primary.replace("#", ""), transparency: 100 },
            fill: { color: colors.primary.replace("#", "") },
          });
          if (profile.backgroundTreatment !== "minimal") {
            slide.addShape(pptx.ShapeType.ellipse, {
              x: slideWidth * 0.73,
              y: slideHeight * 0.03,
              w: slideWidth * 0.22,
              h: slideHeight * 0.34,
              line: {
                color: colors.secondary.replace("#", ""),
                transparency: 100,
              },
              fill: {
                color: colors.secondary.replace("#", ""),
                transparency: 24,
              },
            });
            slide.addShape(pptx.ShapeType.ellipse, {
              x: slideWidth * 0.79,
              y: slideHeight * 0.1,
              w: slideWidth * 0.14,
              h: slideHeight * 0.22,
              line: {
                color: colors.surface.replace("#", ""),
                transparency: 28,
                width: 1.2,
              },
              fill: {
                color: colors.primary.replace("#", ""),
                transparency: 100,
              },
            });
            slide.addShape(pptx.ShapeType.rect, {
              x: 0,
              y: slideHeight * 0.89,
              w: slideWidth,
              h: slideHeight * 0.11,
              line: {
                color: colors.accent.replace("#", ""),
                transparency: 100,
              },
              fill: { color: colors.accent.replace("#", ""), transparency: 18 },
            });
          }
          if (profile.backgroundTreatment === "editorial-grid") {
            for (let lineIndex = 1; lineIndex <= 5; lineIndex++) {
              const y = slideHeight * (0.18 + lineIndex * 0.1);
              slide.addShape(pptx.ShapeType.line, {
                x: slideWidth * 0.06,
                y,
                w: slideWidth * 0.88,
                h: 0,
                line: {
                  color: colors.surface.replace("#", ""),
                  transparency: 83,
                  width: 0.45,
                },
              });
            }
          }
          if (profile.decorativeMotif === "geometric") {
            slide.addShape(pptx.ShapeType.rect, {
              x: slideWidth * 0.76,
              y: slideHeight * 0.48,
              w: slideWidth * 0.18,
              h: slideHeight * 0.2,
              rotate: 18,
              line: {
                color: colors.accent.replace("#", ""),
                transparency: 65,
                width: 1,
              },
              fill: {
                color: colors.accent.replace("#", ""),
                transparency: 100,
              },
            });
          }
        }
        slide.addShape(pptx.ShapeType.line, {
          x: slideWidth * 0.055,
          y: slideHeight * 0.105,
          w: slideWidth * 0.89,
          h: 0,
          line: { color: colors.accent.replace("#", ""), width: 1.4 },
        });
        slide.addText(active.docTitle || "", {
          x: slideWidth * 0.055,
          y: slideHeight * 0.035,
          w: logoSize ? slideWidth * 0.76 : slideWidth * 0.89,
          h: slideHeight * 0.045,
          fontFace: active.design?.font || undefined,
          fontSize: 9,
          color: colors.surface.replace("#", ""),
          align: "right",
          rtlMode: true,
          margin: 0,
        });
        addLogo(slide, pageArtwork === artwork.cover);
      };
      const cover = pptx.addSlide();
      addBackground(cover, artwork.cover);
      cover.addText(active.docTitle || "", {
        x: slideWidth * 0.09,
        y: slideHeight * 0.34,
        w: slideWidth * 0.82,
        h: slideHeight * 0.19,
        fontFace: active.design?.font || undefined,
        fontSize: orientation === "portrait" ? 30 : 34,
        bold: true,
        color: (artwork.cover ? colors.ink : colors.surface).replace("#", ""),
        align: "right",
        rtlMode: true,
        breakLine: false,
        fit: "shrink",
      });
      cover.addText(active.subtitle || "", {
        x: slideWidth * 0.09,
        y: slideHeight * 0.55,
        w: slideWidth * 0.82,
        h: slideHeight * 0.1,
        fontFace: active.design?.font || undefined,
        fontSize: 17,
        color: (artwork.cover ? colors.ink : colors.secondary).replace("#", ""),
        align: "right",
        rtlMode: true,
        fit: "shrink",
      });
      sections.forEach((section, index) => {
        const slide = pptx.addSlide();
        addBackground(slide, artwork.body);
        if (artwork.body?.dataUrl)
          slide.addShape(pptx.ShapeType.rect, {
            x: slideWidth * 0.055,
            y: slideHeight * 0.19,
            w: slideWidth * 0.89,
            h: slideHeight * 0.72,
            line: { color: "FFFFFF", transparency: 100 },
            fill: { color: "FFFFFF", transparency: 7 },
          });
        slide.addText(section.title, {
          x: slideWidth * 0.07,
          y: slideHeight * 0.15,
          w: slideWidth * 0.86,
          h: slideHeight * 0.12,
          fontFace: active.design?.font || undefined,
          fontSize: orientation === "portrait" ? 22 : 25,
          bold: true,
          color: (artwork.body ? colors.ink : colors.surface).replace("#", ""),
          align: "right",
          rtlMode: true,
          fit: "shrink",
        });
        slide.addText(section.lines.join("\n"), {
          x: slideWidth * 0.075,
          y: slideHeight * 0.31,
          w: slideWidth * 0.84,
          h: slideHeight * 0.56,
          fontFace: active.design?.font || undefined,
          fontSize: 16,
          color: (artwork.body ? colors.ink : colors.surface).replace("#", ""),
          align: "right",
          valign: "mid",
          rtlMode: true,
          breakLine: false,
          bullet: { indent: 20 },
          paraSpaceAfterPt: 10,
          fit: "shrink",
        });
        slide.addText(String(index + 1).padStart(2, "0"), {
          x: slideWidth * 0.86,
          y: slideHeight * 0.9,
          w: slideWidth * 0.07,
          h: slideHeight * 0.05,
          fontFace: active.design?.font || undefined,
          fontSize: 11,
          color: colors.accent.replace("#", ""),
          align: "right",
          rtlMode: true,
        });
      });
      const blob = await pptx.write({ outputType: "blob" });
      downloadBlob(blob, `${safeName(active.docTitle)}.pptx`);
      setShowExport(false);
    } catch (error) {
      setNotice(`ساخت PowerPoint انجام نشد: ${error.message}`);
    }
  };
  const exportHtml = async () => {
    try {
      const logoData = await getLogoDataUrl(active);
      const baseDesign = active.design || defaultDesign;
      const activeDesign = {
        ...baseDesign,
        font: baseDesign.font,
        ...(await loadTemplateArtwork(active, baseDesign, logoData)),
      };
      const html = buildBrandedHtml(active, activeDesign, logoData);
      downloadBlob(
        new Blob([html], { type: "text/html;charset=utf-8" }),
        `${safeName(active.docTitle)}.html`,
      );
      setShowExport(false);
    } catch (error) {
      setNotice(`ساخت HTML انجام نشد: ${error.message}`);
    }
  };
  const printDoc = async () => {
    if (!active) return;
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setNotice("برای چاپ، اجازهٔ بازشدن پنجرهٔ جدید را بده.");
      return;
    }
    try {
      const logoData = await getLogoDataUrl(active);
      const baseDesign = active.design || defaultDesign;
      const activeDesign = {
        ...baseDesign,
        font: baseDesign.font,
        ...(await loadTemplateArtwork(active, baseDesign, logoData)),
      };
      const html = buildBrandedHtml(active, activeDesign, logoData);
      printWindow.addEventListener(
        "load",
        () => {
          printWindow.focus();
          printWindow.print();
        },
        { once: true },
      );
      printWindow.onafterprint = () => printWindow.close();
      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();
      setShowExport(false);
    } catch (error) {
      printWindow.close();
      setNotice(`آماده‌سازی چاپ انجام نشد: ${error.message}`);
    }
  };

  if (authPhase === "admin")
    return (
      <AdminConsole
        csrfToken={csrfToken}
        onLogout={() => window.location.reload()}
      />
    );

  if (authPhase !== "ready") {
    return (
      <AuthGate
        phase={authPhase}
        message={authMessage}
        health={health}
        onRetry={() => window.location.reload()}
      />
    );
  }

  return (
    <div className="app-shell" dir="rtl">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <WandSparkles size={19} />
          </div>
          <div>
            <b>نقش‌نگار</b>
            <span>استودیوی طراحی هوشمند</span>
          </div>
        </div>
        <button
          className="new-doc-button"
          onClick={() => newProject()}
          disabled={session.role === "viewer" || demoMode}
          title={
            demoMode
              ? "ایجاد گفتگوی پایدار پس از اتصال فضای کاری فعال می‌شود"
              : "گفتگوی تازه"
          }
        >
          <Plus size={18} />
          <span>گفتگوی تازه</span>
        </button>
        <div className="nav-label">فضای کاری</div>
        <nav className="main-nav">
          <button
            className={section === "chat" ? "nav-item selected" : "nav-item"}
            onClick={() => setSection("chat")}
          >
            <MessageSquareText size={17} />
            <span>گفتگو با مدل</span>
          </button>
          <button
            className={section === "studio" ? "nav-item selected" : "nav-item"}
            onClick={() => setSection("studio")}
          >
            <FileText size={17} />
            <span>ویرایش محتوا</span>
          </button>
          <button
            className={section === "design" ? "nav-item selected" : "nav-item"}
            onClick={() => setSection("design")}
          >
            <Image size={17} />
            <span>قالب و هویت گفتگو</span>
          </button>
        </nav>
        <div className="project-heading">
          <span>گفتگوهای اخیر</span>
          <button
            onClick={() => newProject()}
            title={demoMode ? "با اتصال فضای کاری فعال می‌شود" : "ساخت گفتگو"}
            disabled={session.role === "viewer" || demoMode}
          >
            <Plus size={15} />
          </button>
        </div>
        <div className="project-list">
          {!projects.length && (
            <div className="project-list-empty">
              <FileText size={17} />
              <span>هنوز گفتگویی ندارید</span>
            </div>
          )}
          {projects.map((p) => (
            <div
              className={`project-row ${p.id === activeId ? "active" : ""}`}
              key={p.id}
            >
              <button
                className={`project-link ${p.id === activeId ? "active" : ""}`}
                onClick={() => changeActive(p.id)}
                aria-current={p.id === activeId ? "page" : undefined}
              >
                <span className="project-dot">
                  <FileText size={14} />
                </span>
                <span className="project-copy">
                  <b>{p.title}</b>
                  <small>
                    {p.type} · {formatUpdated(p.updatedAt)}
                  </small>
                </span>
              </button>
              {session.role !== "viewer" && (
                <button
                  className="project-delete"
                  aria-label={`حذف گفتگو ${p.title}`}
                  title="حذف گفتگو"
                  onClick={() => deleteProject(p.id)}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="privacy-small">
            <ShieldCheck size={14} />
            <span>{demoMode ? "پیش‌نمایش محلی" : "فضای کاری سازمانی"}</span>
          </div>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar simple-topbar">
          <div className="simple-topbar-title">
            <b>
              {section === "design"
                ? "قالب و هویت همین گفتگو"
                : section === "studio"
                  ? active?.docTitle || "ویرایش محتوا"
                  : active?.title || "فضای کاری"}
            </b>
            <small>
              {section === "design"
                ? "تنظیم اختصاصی برای همین گفتگو"
                : "از ایده تا خروجی طراحی‌شده، در یک گفتگو"}
            </small>
          </div>
          <div className="top-actions">
            <span
              className={`provider-badge ${aiStatus.available ? "connected" : "offline"}`}
            >
              <i />
              {aiStatus.available
                ? `متصل به ${aiStatus.provider}`
                : "مدل پیکربندی نشده"}
            </span>
            <div
              className={`save-status ${saving ? "is-saving" : saveError ? "has-error" : ""}`}
            >
              <span className="save-dot">
                {saving ? (
                  <LoaderCircle size={12} />
                ) : saveError ? (
                  <X size={12} />
                ) : demoMode ? (
                  <ShieldCheck size={12} />
                ) : (
                  <Check size={12} />
                )}
              </span>
              {saving
                ? "در حال ذخیره"
                : saveError
                  ? "ذخیره‌سازی ناموفق"
                  : demoMode
                    ? "فقط پیش‌نمایش"
                    : "ذخیره شد"}
            </div>
            {!demoMode && (
              <span
                className="workspace-user"
                title={session.user.email || session.user.name}
              >
                {session.user.name || session.user.email || session.role}
              </span>
            )}
            {!demoMode && (
              <button
                className="workspace-logout"
                onClick={logout}
                title="خروج از حساب سازمانی"
                aria-label="خروج"
              >
                <LogOut size={15} />
              </button>
            )}
          </div>
        </header>
        {demoMode && (
          <div className="demo-preview-banner" role="status">
            <ShieldCheck size={15} />
            <span>
              پیش‌نمایش محلی <b>ذخیره‌سازی غیرفعال</b>
            </span>
          </div>
        )}
        {!active ? (
          <div className="workspace-empty">
            <div className="empty-state-art" aria-hidden="true">
              <span className="empty-art-ring ring-one" />
              <span className="empty-art-ring ring-two" />
              <div className="empty-art-sheet">
                <FileText size={30} />
              </div>
              <span className="empty-art-spark">
                <Sparkles size={16} />
              </span>
            </div>
            <span className="workspace-empty-kicker">فضای کاری شما</span>
            <h1>
              {demoMode ? "از اینجا شروع کنید" : "به فضای کاری خوش آمدید"}
            </h1>
            <p>
              {demoMode
                ? "گفتگوها، طراحی محتوا و خروجی‌های شما در این فضا قرار می‌گیرند."
                : "یک گفتگوی تازه بسازید و از ایده تا سند نهایی پیش بروید."}
            </p>
            <div className="workspace-empty-capabilities">
              <span>
                <MessageSquareText size={15} /> گفتگوی هوشمند
              </span>
              <span>
                <Image size={15} /> طراحی هویت بصری
              </span>
              <span>
                <ArrowDownToLine size={15} /> خروجی قابل ویرایش
              </span>
            </div>
            {demoMode ? (
              <div className="workspace-empty-notice">
                <ShieldCheck size={16} />
                <span>
                  برای ایجاد و ذخیرهٔ گفتگو، فضای کاری پایدار باید متصل باشد.
                </span>
              </div>
            ) : session.role === "viewer" ? (
              <span className="workspace-empty-permission">
                برای ساخت گفتگو از مدیر فضای کاری دسترسی ویرایش بخواهید.
              </span>
            ) : (
              <button
                className="primary-btn workspace-empty-cta"
                onClick={newProject}
              >
                <Plus size={17} /> ساخت اولین گفتگو
              </button>
            )}
          </div>
        ) : section === "studio" ? (
          <div
            className={`studio-page ${session.role === "viewer" ? "read-only" : ""}`}
          >
            <header className="studio-toolbar">
              <div className="studio-document-heading">
                <FileText size={19} />
                <label>
                  <span>نام پروژه</span>
                  <input
                    value={active.docTitle}
                    readOnly={session.role === "viewer"}
                    aria-label="نام پروژه"
                    onChange={(event) =>
                      patch({
                        docTitle: event.target.value,
                        title: event.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <div className="studio-actions">
                <button
                  className="tool-btn"
                  title="واگرد"
                  disabled={!history.length}
                  onClick={undo}
                >
                  <Undo2 size={17} />
                </button>
                <button
                  className="tool-btn"
                  title="انجام دوباره"
                  disabled={!future.length}
                  onClick={redo}
                >
                  <Redo2 size={17} />
                </button>
                <button
                  className="tool-btn"
                  onClick={() =>
                    setEditorMode(editorMode === "text" ? "preview" : "text")
                  }
                >
                  <AlignRight size={17} />
                  <span>
                    {editorMode === "text" ? "پیش‌نمایش محتوا" : "ویرایش متن"}
                  </span>
                </button>
                <button
                  className="tool-btn"
                  disabled={session.role === "viewer"}
                  onClick={() => {
                    setUploadRole("content");
                    fileRef.current?.click();
                  }}
                >
                  <Paperclip size={16} />
                  <span>افزودن محتوا</span>
                </button>
                <div className="export-wrap">
                  <button
                    className="primary-btn export-btn"
                    onClick={() => setShowExport(!showExport)}
                  >
                    <ArrowDownToLine size={16} /> خروجی‌های موجود{" "}
                    <ChevronDown size={14} />
                  </button>
                  {showExport && (
                    <div className="export-menu">
                      <div className="menu-title">فرمت‌های پشتیبانی‌شده</div>
                      <button onClick={exportDocx}>
                        <span className="format-badge word">W</span>
                        <span>
                          <b>Word</b>
                          <small>DOCX · قابل ویرایش</small>
                        </span>
                        <ChevronLeft size={15} />
                      </button>
                      <button onClick={printDoc}>
                        <span className="format-badge pdf">P</span>
                        <span>
                          <b>چاپ / ذخیره به PDF</b>
                          <small>از پنجرهٔ چاپ مرورگر</small>
                        </span>
                        <ChevronLeft size={15} />
                      </button>
                      <button onClick={exportHtml}>
                        <span className="format-badge web">&lt;/&gt;</span>
                        <span>
                          <b>HTML</b>
                          <small>فایل وب قابل ویرایش</small>
                        </span>
                        <ChevronLeft size={15} />
                      </button>
                      <button onClick={exportTxt}>
                        <span className="format-badge txt">T</span>
                        <span>
                          <b>متن ساده</b>
                          <small>TXT</small>
                        </span>
                        <ChevronLeft size={15} />
                      </button>
                      <button onClick={exportPptx}>
                        <span className="format-badge pdf">P</span>
                        <span>
                          <b>ارائه</b>
                          <small>PowerPoint · PPTX</small>
                        </span>
                        <ChevronLeft size={15} />
                      </button>
                      <button onClick={exportXlsx}>
                        <span className="format-badge word">X</span>
                        <span>
                          <b>صفحه‌گسترده</b>
                          <small>Excel · XLSX</small>
                        </span>
                        <ChevronLeft size={15} />
                      </button>
                      <button onClick={exportMarkdown}>
                        <span className="format-badge txt">M</span>
                        <span>
                          <b>Markdown</b>
                          <small>MD · ساختار تیترها حفظ می‌شود</small>
                        </span>
                        <ChevronLeft size={15} />
                      </button>
                      <button onClick={exportCsv}>
                        <span className="format-badge txt">C</span>
                        <span>
                          <b>دادهٔ جدولی</b>
                          <small>CSV · جدول‌های سند</small>
                        </span>
                        <ChevronLeft size={15} />
                      </button>
                      <button onClick={exportJson}>
                        <span className="format-badge web">{"{}"}</span>
                        <span>
                          <b>دادهٔ ساخت‌یافته</b>
                          <small>JSON</small>
                        </span>
                        <ChevronLeft size={15} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </header>
            <section className="studio-editor-panel">
              <div className="studio-document-meta">
                <label>
                  <span>زیرعنوان</span>
                  <input
                    value={active.subtitle}
                    readOnly={session.role === "viewer"}
                    onChange={(event) =>
                      patch({ subtitle: event.target.value })
                    }
                  />
                </label>
                <span className="studio-format-badge">
                  {active.outputFormat || "docx"}
                </span>
              </div>
              <div className="studio-content-heading">
                <b>محتوای پروژه</b>
                <span>
                  {active.content.length.toLocaleString("fa-IR")} نویسه
                </span>
              </div>
              {editorMode === "text" ? (
                <textarea
                  className="studio-content-editor"
                  value={active.content}
                  readOnly={session.role === "viewer"}
                  onChange={(event) => editContent(event.target.value)}
                  aria-label="محتوای قابل ویرایش"
                  spellCheck="false"
                />
              ) : active.content.trim() ? (
                <div className="studio-content-preview">
                  {active.outputFormat === "infographic" ? (
                    <InfographicPreview
                      projectId={active.id}
                      title={active.docTitle}
                      subtitle={active.subtitle}
                      content={active.content}
                      brand={active.design || defaultDesign}
                      readOnly={session.role === "viewer"}
                      onLayoutChange={(infographicLayout) =>
                        patch({
                          design: {
                            ...(active.design || defaultDesign),
                            infographicLayout,
                          },
                        })
                      }
                    />
                  ) : (
                    <>
                      <BrandDocumentHeader
                        brand={active.design || defaultDesign}
                        logo={active.logo || ""}
                        title={active.docTitle}
                        subtitle={active.subtitle}
                      />
                      <DocumentPreview
                        content={active.content}
                        style={brandStyle(active.design || defaultDesign)}
                      />
                    </>
                  )}
                </div>
              ) : (
                <div className="studio-empty-state">
                  <FileText size={22} />
                  <p>هنوز محتوایی در این پروژه نیست.</p>
                  <span>
                    از گفتگو درخواست طراحی بده یا متن را مستقیماً در حالت ویرایش
                    وارد کن.
                  </span>
                  <button
                    className="secondary-btn"
                    onClick={() => setEditorMode("text")}
                  >
                    شروع ویرایش متن
                  </button>
                </div>
              )}
              <footer className="studio-editor-footer">
                <button
                  className="secondary-btn"
                  onClick={() => setSection("chat")}
                >
                  <MessageSquareText size={14} /> ادامه در گفتگو
                </button>
                <span>
                  <ShieldCheck size={13} />
                  {demoMode
                    ? "این نمایش محلی ذخیره نمی‌شود"
                    : "ذخیرهٔ خودکار در پایگاه دادهٔ فضای کاری"}
                </span>
              </footer>
            </section>
          </div>
        ) : section === "design" ? (
          <BrandPage
            logo={active.logo || ""}
            logoName={active.logoName || ""}
            brand={active.design || defaultDesign}
            readOnly={session.role === "viewer"}
            demoMode={demoMode}
            onBrandChange={(updates) =>
              patch({
                design: { ...(active.design || defaultDesign), ...updates },
              })
            }
            onUpload={() => logoRef.current?.click()}
            onRemoveLogo={() => removeAsset(active.logoAssetId)}
            onBack={() => setSection("chat")}
          />
        ) : (
          <ChatPage
            project={active}
            logo={active.logo || ""}
            messages={messages}
            prompt={prompt}
            setPrompt={setPrompt}
            busy={busy}
            aiStatus={aiStatus}
            readOnly={session.role === "viewer"}
            attachments={active.references || []}
            onSend={applyPrompt}
            onGenerateImage={generateImage}
            onUpload={(role) => {
              setUploadRole(role);
              fileRef.current?.click();
            }}
            onRemoveAttachment={removeAsset}
            onOpenDocument={() => setSection("studio")}
            onExport={exportDocx}
            onPrint={printDoc}
            onOutputChange={(outputFormat) => patch({ outputFormat })}
            onTitleChange={(value) => patch({ docTitle: value, title: value })}
            onBrandChange={(updates) =>
              patch({
                design: { ...(active.design || defaultDesign), ...updates },
              })
            }
            onBrand={() => setSection("design")}
            brand={active.design || defaultDesign}
          />
        )}
        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden-input"
          onChange={(e) => {
            handleUpload(e.target.files, uploadRole);
            e.target.value = "";
          }}
        />
        <input
          ref={logoRef}
          className="hidden-input"
          type="file"
          accept="image/png,image/jpeg"
          onChange={(e) => {
            if (e.target.files?.[0]) handleLogoUpload(e.target.files[0]);
            e.target.value = "";
          }}
        />
      </main>
      {pendingEdit && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) rejectPending();
          }}
        >
          <section
            className="review-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="review-title"
          >
            <div className="review-head">
              <div>
                <span className="modal-kicker">بازبینی تغییر</span>
                <h2 id="review-title">پیشنهاد آمادهٔ بررسی است</h2>
                <p>
                  درخواست: «{pendingEdit.request}»{" "}
                  <span>· {pendingEdit.source}</span>
                </p>
              </div>
              <button
                className="icon-btn"
                onClick={rejectPending}
                aria-label="بستن"
              >
                <X size={19} />
              </button>
            </div>
            <div className="review-columns">
              <div className="review-column original">
                <b>
                  <span /> متن فعلی
                </b>
                <pre>{pendingEdit.original}</pre>
              </div>
              <div className="review-column proposed">
                <b>
                  <span /> متن پیشنهادی
                </b>
                <pre>{pendingEdit.next}</pre>
              </div>
            </div>
            {pendingEdit.nextDesign && (
              <section className="design-review">
                <b>هویت بصری و چیدمان پیشنهادی</b>
                <p>
                  {pendingEdit.nextDesign.name || "بدون نام برند"}
                  {pendingEdit.nextDesign.tagline
                    ? ` · ${pendingEdit.nextDesign.tagline}`
                    : ""}
                  {pendingEdit.nextDesign.font
                    ? ` · فونت ${pendingEdit.nextDesign.font}`
                    : ""}
                </p>
                {pendingEdit.nextDesign.templateProfile && (
                  <p>
                    چیدمان: {pendingEdit.nextDesign.templateProfile.composition}
                    {` · ${pendingEdit.nextDesign.templateProfile.pageOrientation || ""}`}
                    {` · ${pendingEdit.nextDesign.templateProfile.density || ""}`}
                  </p>
                )}
                <div className="design-review-colors">
                  {(pendingEdit.nextDesign.colors || []).map((color) => (
                    <span key={color.id}>
                      <i
                        style={{
                          background: /^#[\da-f]{6}$/i.test(color.value)
                            ? color.value
                            : "#ffffff",
                        }}
                      />
                      {color.name || color.id} {color.value}
                    </span>
                  ))}
                </div>
                <small>
                  با پذیرش، این هویت و ریتم ساختاری نسخه به‌عنوان الگوی تأییدشدهٔ
                  همین پروژه ذخیره می‌شود؛ پیشنهاد ردشده جای آن را نمی‌گیرد.
                </small>
              </section>
            )}
            <div className="review-warning">
              <ShieldCheck size={14} /> متن و هویت پیشنهادی را بررسی کن؛ فقط با
              پذیرش تو اعمال و ذخیره می‌شوند.
            </div>
            <div className="review-actions">
              <button className="secondary-btn" onClick={rejectPending}>
                رد کردن
              </button>
              <button className="primary-btn" onClick={acceptPending}>
                <Check size={15} /> پذیرش تغییر
              </button>
            </div>
          </section>
        </div>
      )}
      {notice && (
        <div className="toast">
          <span className="toast-icon">
            <Sparkles size={15} />
          </span>
          {notice}
          <button onClick={() => setNotice("")}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

function AuthGate({ phase, message, health, onRetry }) {
  const pending = phase === "loading";
  const configured = phase === "signed-out";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const localEnabled = health?.localLoginEnabled !== false;
  const submitLogin = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setLoginError("");
    try {
      const response = await fetch("/api/local-auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "ورود انجام نشد. دوباره تلاش کنید.");
      window.location.reload();
    } catch (error) {
      setLoginError(error.message);
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-shell" dir="rtl">
      <div className="auth-layout">
        <section className="auth-panel">
          <a className="auth-logo-row" href="/" aria-label="نقش‌نگار">
            <span className="auth-brand-mark">
              <WandSparkles size={20} strokeWidth={1.9} />
            </span>
            <span className="auth-wordmark">
              <b>نقش‌نگار</b>
              <small>استودیوی طراحی هوشمند</small>
            </span>
          </a>
          <div className="auth-content">
            <span className="auth-eyebrow">ورود به فضای کاری</span>
            <h1>
              به نقش‌نگار
              <br />
              <span>خوش آمدید</span>
            </h1>
            <p className="auth-description">
              طراحی و تولید اسناد فارسی را در یک فضای کاری یکپارچه ادامه دهید.
            </p>
            {phase === "service-error" && (
              <div className="auth-error auth-bootstrap-error" role="alert">
                <span>{message || "اتصال به سرویس ورود برقرار نشد."}</span>
                <button type="button" onClick={onRetry}>
                  تلاش دوباره
                </button>
              </div>
            )}
            {pending ? (
              <div className="auth-loading">
                <LoaderCircle className="auth-spinner" size={18} /> در حال
                آماده‌سازی ورود…
              </div>
            ) : (
              <form className="local-login-form" onSubmit={submitLogin}>
                <label className="auth-field">
                  <span>نام کاربری</span>
                  <span className="auth-input-wrap">
                    <UserRound size={17} aria-hidden="true" />
                    <input
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                      placeholder="نام کاربری خود را وارد کنید"
                    />
                  </span>
                </label>
                <label className="auth-field">
                  <span>گذرواژه</span>
                  <span className="auth-input-wrap">
                    <LockKeyhole size={17} aria-hidden="true" />
                    <input
                      type={passwordVisible ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder="گذرواژه را وارد کنید"
                    />
                    <button
                      type="button"
                      className="auth-password-toggle"
                      onClick={() => setPasswordVisible((value) => !value)}
                      aria-label={
                        passwordVisible ? "پنهان کردن گذرواژه" : "نمایش گذرواژه"
                      }
                    >
                      {passwordVisible ? (
                        <EyeOff size={17} />
                      ) : (
                        <Eye size={17} />
                      )}
                    </button>
                  </span>
                </label>
                {loginError && (
                  <div className="auth-error" role="alert">
                    {loginError}
                  </div>
                )}
                {!localEnabled && !health?.authConfigured && (
                  <div className="auth-error" role="status">
                    ورود در این محیط پیکربندی نشده است.
                  </div>
                )}
                <button
                  className="auth-submit"
                  disabled={
                    submitting || (!localEnabled && !health?.authConfigured)
                  }
                >
                  <span>
                    {submitting ? "در حال ورود…" : "ورود به فضای کار"}
                  </span>
                  {submitting ? (
                    <LoaderCircle className="auth-submit-spinner" size={18} />
                  ) : (
                    <ArrowLeft size={18} />
                  )}
                </button>
                {configured && health?.authConfigured && (
                  <div className="auth-divider">
                    <span>یا</span>
                  </div>
                )}
                {configured && health?.authConfigured && (
                  <a className="auth-sso-button" href="/api/auth/login">
                    ورود سازمانی با SSO <ArrowLeft size={16} />
                  </a>
                )}
              </form>
            )}
          </div>
          <footer className="auth-footer">
            <span>© ۱۴۰۵ نقش‌نگار</span>
            <span className="auth-footer-dot" />
            <span>طراحی برای ایده‌های بزرگ</span>
          </footer>
        </section>

        <aside className="auth-visual" aria-label="معرفی نقش‌نگار">
          <div className="auth-visual-grain" />
          <div className="auth-visual-top">
            <span className="auth-visual-orbit">
              <Sparkles size={15} />
            </span>
            <span>طراحی، با نگاهی تازه</span>
          </div>
          <div className="auth-visual-copy">
            <span className="auth-visual-kicker">از ایده تا ارائه</span>
            <h2>
              هر سند،
              <br />
              یک تجربهٔ <em>ماندگار</em>
            </h2>
            <p>محتوا، هویت بصری و خروجی حرفه‌ای؛ همه در کنار هم.</p>
          </div>
          <div className="auth-artwork" aria-hidden="true">
            <div className="auth-art-orbit orbit-a" />
            <div className="auth-art-orbit orbit-b" />
            <div className="auth-paper-card">
              <div className="auth-paper-head">
                <span className="auth-paper-mark">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="auth-paper-label">قالب و هویت بصری</span>
                <span className="auth-paper-menu">•••</span>
              </div>
              <div className="auth-paper-title">
                <i />
                <i />
              </div>
              <div className="auth-paper-body">
                <div className="auth-paper-lines">
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
                <div className="auth-paper-shape">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
              <div className="auth-paper-foot">
                <span />
                <span />
                <span />
              </div>
            </div>
            <div className="auth-float-card auth-palette-card">
              <span className="auth-float-icon">
                <Sparkles size={15} />
              </span>
              <span>
                <b>هویت بصری</b>
                <small>رنگ و تایپوگرافی</small>
              </span>
              <i className="auth-swatch swatch-one" />
              <i className="auth-swatch swatch-two" />
              <i className="auth-swatch swatch-three" />
            </div>
            <div className="auth-float-card auth-export-card">
              <span className="auth-export-check">
                <Check size={14} />
              </span>
              <span>
                <b>آمادهٔ ارائه</b>
                <small>خروجی ویرایش‌پذیر</small>
              </span>
              <span className="auth-export-tag">DOCX</span>
            </div>
          </div>
          <div className="auth-visual-bottom">
            <span>
              <i /> طراحی یکپارچه
            </span>
            <span>
              <i /> خروجی قابل ویرایش
            </span>
            <span>
              <i /> پشتیبانی از زبان فارسی
            </span>
          </div>
        </aside>
      </div>
    </main>
  );
}

function AdminConsole({ csrfToken, onLogout }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("providers");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    presetId: "openai",
    name: "OpenAI Chat",
    baseUrl: "https://api.openai.com/v1",
    modelsPath: "/models",
    apiKey: "",
    model: "",
    enabled: true,
    imageGeneration: false,
  });
  const [imageForm, setImageForm] = useState({
    presetId: "openai",
    name: "OpenAI Image",
    baseUrl: "https://api.openai.com/v1",
    modelsPath: "/models",
    imagePath: "/images/generations",
    apiKey: "",
    model: "",
    enabled: true,
    imageGeneration: true,
  });
  const [imageEnabled, setImageEnabled] = useState(null);
  const [models, setModels] = useState([]);
  const [imageModels, setImageModels] = useState([]);
  const [modelsTokenState, setModelsToken] = useState("");
  const [imageModelsToken, setImageModelsToken] = useState("");
  const [testPrompt, setTestPrompt] = useState(
    "سلام، لطفاً در یک جمله خودت را معرفی کن.",
  );
  const [imageTestPrompt, setImageTestPrompt] = useState(
    "یک تصویر ساده و تمیز برای آزمایش مدل بساز.",
  );
  const [testOutput, setTestOutput] = useState("");
  const [imageTestOutput, setImageTestOutput] = useState("");
  const api = async (path, options = {}) => {
    const r = await fetch(path, {
      credentials: "same-origin",
      ...options,
      headers: {
        ...(options.body ? { "content-type": "application/json" } : {}),
        ...(options.method && options.method !== "GET"
          ? { "x-csrf-token": csrfToken }
          : {}),
        ...(options.headers || {}),
      },
    });
    const v = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(v.error || "درخواست انجام نشد.");
    return v;
  };
  const load = async () => {
    try {
      const overview = await api("/api/admin/overview");
      setData(overview);
      setImageEnabled((current) =>
        current === null
          ? overview.providers.some((provider) => provider.imageGeneration)
          : current,
      );
      setError("");
    } catch (e) {
      setError(e.message);
    }
  };
  useEffect(() => {
    load();
  }, []);
  const selectedForm = (purpose) => (purpose === "image" ? imageForm : form);
  const updateSelectedForm = (purpose, update) => {
    const setSelected = purpose === "image" ? setImageForm : setForm;
    setSelected((current) => ({ ...current, ...update }));
  };
  const presetChange = (presetId, purpose = "chat") => {
    const preset = data?.presets.find((p) => p.id === presetId);
    const isImage = purpose === "image";
    const setSelected = isImage ? setImageForm : setForm;
    const setModelsFor = isImage ? setImageModels : setModels;
    const setTokenFor = isImage ? setImageModelsToken : setModelsToken;
    setSelected({
      id: "",
      presetId,
      name: isImage
        ? `${preset?.name || "Provider"} Image`
        : preset?.name || "",
      baseUrl: preset?.baseUrl || "",
      modelsPath: preset?.modelsPath || "/models",
      ...(isImage ? { imagePath: "/images/generations" } : {}),
      apiKey: "",
      model: "",
      enabled: true,
      imageGeneration: isImage,
    });
    setModelsFor([]);
    setTokenFor("");
  };
  const updateForm = (purpose, updates) => {
    updateSelectedForm(purpose, updates);
    const affectsModelList = [
      "baseUrl",
      "modelsPath",
      "imagePath",
      "apiKey",
      "imageGeneration",
      "presetId",
      "id",
    ].some((key) => Object.hasOwn(updates, key));
    if (affectsModelList)
      (purpose === "image" ? setImageModelsToken : setModelsToken)("");
    if (Object.hasOwn(updates, "model")) {
      const knownModels = purpose === "image" ? imageModels : models;
      if (!knownModels.includes(updates.model))
        (purpose === "image" ? setImageModelsToken : setModelsToken)("");
    }
  };
  const saveProvider = async (event, purpose = "chat") => {
    event.preventDefault();
    const isImage = purpose === "image";
    const currentForm = selectedForm(purpose);
    const token = isImage ? imageModelsToken : modelsTokenState;
    const setSelected = isImage ? setImageForm : setForm;
    const setTokenFor = isImage ? setImageModelsToken : setModelsToken;
    setBusy(true);
    setError("");
    try {
      const out = await api("/api/admin/providers", {
        method: "POST",
        body: JSON.stringify({
          ...currentForm,
          imageGeneration: isImage,
          modelsToken: token,
        }),
      });
      setSelected({ ...out.provider, apiKey: "", imageGeneration: isImage });
      setTokenFor("");
      setNotice(
        isImage
          ? "اتصال مستقل تولید تصویر ذخیره شد؛ تست تصویر جداگانه اجرا کن."
          : "اتصال مدل عمومی ذخیره شد؛ تست چت را جداگانه اجرا کن.",
      );
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const chooseProvider = (provider) => {
    const purpose = provider.imageGeneration ? "image" : "chat";
    const setSelected = purpose === "image" ? setImageForm : setForm;
    const setModelsFor = purpose === "image" ? setImageModels : setModels;
    const setTokenFor =
      purpose === "image" ? setImageModelsToken : setModelsToken;
    setSelected({ ...provider, presetId: provider.presetId, apiKey: "" });
    setModelsFor([]);
    setTokenFor("");
    if (purpose === "image") setImageEnabled(true);
  };
  const registerManualModel = async (purpose = "chat") => {
    const isImage = purpose === "image";
    const currentForm = selectedForm(purpose);
    const setModelsFor = isImage ? setImageModels : setModels;
    const setTokenFor = isImage ? setImageModelsToken : setModelsToken;
    setBusy(true);
    setError("");
    try {
      const out = await api("/api/admin/providers/models", {
        method: "POST",
        body: JSON.stringify({
          ...currentForm,
          imageGeneration: isImage,
          registerManualModel: true,
          manualModel: currentForm.model,
        }),
      });
      setModelsFor(out.models);
      setTokenFor(out.modelsToken);
      setNotice(
        `مدل دستی «${currentForm.model}» برای ${isImage ? "تصویر" : "چت"} ثبت شد؛ حالا اتصال را ذخیره کن.`,
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const fetchModels = async (purpose = "chat") => {
    const isImage = purpose === "image";
    const currentForm = selectedForm(purpose);
    const setModelsFor = isImage ? setImageModels : setModels;
    const setTokenFor = isImage ? setImageModelsToken : setModelsToken;
    setBusy(true);
    setError("");
    setTokenFor("");
    try {
      const out = await api("/api/admin/providers/models", {
        method: "POST",
        body: JSON.stringify({ ...currentForm, imageGeneration: isImage }),
      });
      setModelsFor(out.models);
      setTokenFor(out.modelsToken);
      setNotice(
        `${out.models.length} ${isImage ? "مدل تصویر" : "مدل چت"} دریافت شد؛ همان اتصال را انتخاب و ذخیره کن.`,
      );
    } catch (e) {
      setModelsFor([]);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const toggleImageConfig = async (enabled) => {
    setImageEnabled(enabled);
    if (enabled) return;
    const activeImage = data?.providers.find(
      (provider) => provider.activeImage,
    );
    if (!activeImage) return;
    try {
      await api(
        `/api/admin/providers/${encodeURIComponent(activeImage.id)}/deactivate`,
        { method: "POST", body: JSON.stringify({ purpose: "image" }) },
      );
      setNotice("مدل مستقل تصویر غیرفعال شد؛ تنظیمات ذخیره‌شده باقی ماند.");
      await load();
    } catch (e) {
      setError(e.message);
      setImageEnabled(true);
    }
  };
  const activateProvider = async (id, purpose = "chat") => {
    setBusy(true);
    setError("");
    try {
      await api(`/api/admin/providers/${encodeURIComponent(id)}/activate`, {
        method: "POST",
        body: JSON.stringify({ purpose }),
      });
      setNotice(
        purpose === "image"
          ? "این ارائه‌دهنده برای تولید تصویر فعال شد."
          : "این ارائه‌دهنده برای فراخوانی‌های عمومی نقش‌نگار فعال شد.",
      );
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const test = async (purpose = "chat") => {
    const isImage = purpose === "image";
    const currentForm = selectedForm(purpose);
    const setOutput = isImage ? setImageTestOutput : setTestOutput;
    const prompt = isImage ? imageTestPrompt : testPrompt;
    setBusy(true);
    setOutput("");
    setError("");
    try {
      const testPath = currentForm.id
        ? `/api/admin/providers/${encodeURIComponent(currentForm.id)}/test`
        : "/api/admin/providers/test";
      const out = await api(testPath, {
        method: "POST",
        body: JSON.stringify({
          ...currentForm,
          imageGeneration: isImage,
          model: currentForm.model,
          prompt,
        }),
      });
      setOutput(out.text);
      setNotice(
        `${isImage ? "تست تصویر" : "تست چت"} موفق · ${out.latencyMs}ms`,
      );
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const removeProvider = async (id) => {
    if (!confirm("این پیکربندی حذف شود؟")) return;
    try {
      await api(`/api/admin/providers/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await load();
    } catch (e) {
      setError(e.message);
    }
  };
  const addUser = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      const out = await api("/api/admin/users", {
        method: "POST",
        body: JSON.stringify({
          username: fd.get("username"),
          name: fd.get("name"),
          role: fd.get("role"),
          password: fd.get("password"),
        }),
      });
      setNotice(out.note);
      e.currentTarget.reset();
      await load();
    } catch (e) {
      setError(e.message);
    }
  };
  const active = data?.providers.find((p) => p.id === form.id);
  const activeImage = data?.providers.find((p) => p.id === imageForm.id);
  return (
    <main className="admin-shell" dir="rtl">
      <header className="admin-top">
        <div>
          <span className="page-kicker">کنسول مدیریت نقش‌نگار</span>
          <h1>مدیریت سامانه</h1>
          <p>ارائه‌دهندگان، اتصال مدل‌ها و پایش درخواست‌های آزمایشی</p>
        </div>
        <button
          className="secondary-btn"
          onClick={async () => {
            try {
              await api("/api/auth/logout", { method: "POST" });
            } finally {
              onLogout();
            }
          }}
        >
          <LogOut size={16} /> خروج
        </button>
      </header>
      <nav className="admin-tabs">
        {[
          ["providers", "ارائه‌دهنده‌ها"],
          ["usage", "مصرف و گزارش"],
          ["users", "کاربران"],
        ].map(([id, label]) => (
          <button
            className={tab === id ? "active" : ""}
            key={id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      {error && <div className="admin-error">{error}</div>}
      {notice && <div className="admin-notice">{notice}</div>}
      <div className="admin-caveat">
        ذخیره‌سازی تنظیمات: {data?.storage || "در حال بررسی…"}. کلیدهای API فقط
        روی backend نگه‌داری می‌شوند و هیچ‌وقت به مرورگر برنمی‌گردند.
      </div>
      {tab === "providers" && (
        <div className="admin-grid provider-admin-grid">
          <section className="admin-card">
            <div className="provider-list-heading">
              <h2>مدل گفتگوی عمومی</h2>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => presetChange(form.presetId || "openai", "chat")}
              >
                اتصال چت تازه
              </button>
            </div>
            <p>
              این اتصال فقط برای گفتگو، پاسخ به منابع و ویرایش سند استفاده
              می‌شود.
            </p>
            <div className="provider-list">
              {(data?.providers || [])
                .filter((provider) => !provider.imageGeneration)
                .map((provider) => (
                  <div className="provider-row" key={provider.id}>
                    <button onClick={() => chooseProvider(provider)}>
                      <b>{provider.name}</b>
                      <small>
                        {provider.verifiedAt
                          ? "اتصال تست و تأیید شد"
                          : provider.configured
                            ? "کلید ثبت است · تست نشده"
                            : "کلید ثبت نشده"}{" "}
                        · {provider.model || "مدلی انتخاب نشده"}
                      </small>
                    </button>
                    <div className="provider-controls">
                      <button
                        className={
                          provider.active
                            ? "provider-active"
                            : "provider-activate"
                        }
                        disabled={busy || provider.active}
                        onClick={() => activateProvider(provider.id, "chat")}
                      >
                        {provider.active ? "فعال برای چت" : "فعال‌سازی چت"}
                      </button>
                      <button
                        className="icon-danger"
                        onClick={() => removeProvider(provider.id)}
                      >
                        حذف
                      </button>
                    </div>
                  </div>
                ))}
            </div>
            <form
              className="admin-form"
              onSubmit={(event) => saveProvider(event, "chat")}
            >
              <label>
                ارائه‌دهنده
                <select
                  value={form.presetId || "custom"}
                  onChange={(event) => presetChange(event.target.value, "chat")}
                >
                  {(data?.presets || []).map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                نام نمایشی
                <input
                  value={form.name || ""}
                  onChange={(event) =>
                    updateForm("chat", { name: event.target.value })
                  }
                  required
                />
              </label>
              <label>
                Base URL
                <input
                  dir="ltr"
                  value={form.baseUrl || ""}
                  onChange={(event) =>
                    updateForm("chat", { baseUrl: event.target.value })
                  }
                  required
                />
              </label>
              <label>
                مسیر دریافت مدل‌ها
                <input
                  dir="ltr"
                  value={form.modelsPath || "/models"}
                  onChange={(event) =>
                    updateForm("chat", { modelsPath: event.target.value })
                  }
                  placeholder="/models"
                />
              </label>
              <label>
                API key{" "}
                <span className="muted">(فقط سمت سرور نگه‌داری می‌شود)</span>
                <input
                  dir="ltr"
                  type="password"
                  autoComplete="new-password"
                  placeholder={
                    active?.configured
                      ? "کلید فعلی محفوظ است؛ برای تعویض وارد کنید"
                      : "کلید چت"
                  }
                  value={form.apiKey || ""}
                  onChange={(event) =>
                    updateForm("chat", { apiKey: event.target.value })
                  }
                />
              </label>
              <label>
                مدل چت
                <>
                  <input
                    dir="ltr"
                    list="chat-model-options"
                    value={form.model || ""}
                    onChange={(event) =>
                      updateForm("chat", { model: event.target.value })
                    }
                    placeholder="مثلاً gapgpt-gemma-26b-a4b"
                    required
                  />
                  <datalist id="chat-model-options">
                    {models.map((model) => (
                      <option key={model} value={model} />
                    ))}
                  </datalist>
                </>
              </label>
              <div className="admin-actions">
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={busy}
                  onClick={() => fetchModels("chat")}
                >
                  {busy
                    ? "در حال دریافت…"
                    : modelsTokenState
                      ? `مدل‌های چت دریافت شد (${models.length})`
                      : "دریافت مدل‌های چت"}
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={busy}
                  onClick={() => registerManualModel("chat")}
                >
                  ثبت شناسهٔ مدل دستی
                </button>
                <button className="primary-btn" disabled={busy}>
                  {busy ? "در حال ذخیره…" : "ذخیره اتصال چت"}
                </button>
              </div>
              {!modelsTokenState && (
                <small className="admin-form-hint">
                  فهرست مدل‌ها و کلید چت مستقل از پیکربندی تولید تصویر است.
                </small>
              )}
            </form>
            <div className="provider-test-box">
              <h3>تست مستقل مدل چت</h3>
              <label>
                پیام آزمایشی
                <textarea
                  rows="3"
                  value={testPrompt}
                  onChange={(event) => setTestPrompt(event.target.value)}
                />
              </label>
              <button
                className="primary-btn test-btn"
                disabled={busy}
                onClick={() => test("chat")}
              >
                {busy ? "در حال تست…" : "ارسال تست چت"}
              </button>
              {testOutput && <pre className="admin-output">{testOutput}</pre>}
            </div>
          </section>

          <section className="admin-card image-provider-card">
            <label className="provider-image-toggle image-provider-switch">
              <input
                type="checkbox"
                checked={Boolean(imageEnabled)}
                onChange={(event) => toggleImageConfig(event.target.checked)}
              />
              <span>
                <b>استفاده از مدل مستقل برای تولید تصویر</b>
                <small>
                  با فعال‌کردن، فرم جداگانه با provider، API key، مدل و تست
                  اختصاصی تصویر باز می‌شود؛ اتصال چت بالا دست‌نخورده می‌ماند.
                </small>
              </span>
            </label>
            {imageEnabled && (
              <>
                <div className="provider-list-heading">
                  <h2>اتصال مستقل تولید تصویر</h2>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() =>
                      presetChange(imageForm.presetId || "openai", "image")
                    }
                  >
                    اتصال تصویر تازه
                  </button>
                </div>
                <p>
                  این پیکربندی و کلید با مدل چت جداست. برای فعال‌شدن، فهرست مدل
                  تصویر را بگیر، ذخیره کن، تست تصویر را بزن و سپس فعالش کن.
                </p>
                <div className="provider-list">
                  {(data?.providers || [])
                    .filter((provider) => provider.imageGeneration)
                    .map((provider) => (
                      <div className="provider-row" key={provider.id}>
                        <button onClick={() => chooseProvider(provider)}>
                          <b>{provider.name}</b>
                          <small>
                            {provider.verifiedAt
                              ? "تولید تصویر تست شده"
                              : provider.configured
                                ? "کلید ثبت است · تست نشده"
                                : "کلید ثبت نشده"}{" "}
                            · {provider.model || "مدلی انتخاب نشده"}
                          </small>
                        </button>
                        <div className="provider-controls">
                          <button
                            className={
                              provider.activeImage
                                ? "provider-active"
                                : "provider-activate"
                            }
                            disabled={busy || provider.activeImage}
                            onClick={() =>
                              activateProvider(provider.id, "image")
                            }
                          >
                            {provider.activeImage
                              ? "فعال برای تصویر"
                              : "فعال‌سازی تصویر"}
                          </button>
                          <button
                            className="icon-danger"
                            onClick={() => removeProvider(provider.id)}
                          >
                            حذف
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
                <form
                  className="admin-form"
                  onSubmit={(event) => saveProvider(event, "image")}
                >
                  <label>
                    ارائه‌دهنده تصویر
                    <select
                      value={imageForm.presetId || "custom"}
                      onChange={(event) =>
                        presetChange(event.target.value, "image")
                      }
                    >
                      {(data?.presets || []).map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    نام نمایشی
                    <input
                      value={imageForm.name || ""}
                      onChange={(event) =>
                        updateForm("image", { name: event.target.value })
                      }
                      required
                    />
                  </label>
                  <label>
                    Base URL تصویر
                    <input
                      dir="ltr"
                      value={imageForm.baseUrl || ""}
                      onChange={(event) =>
                        updateForm("image", { baseUrl: event.target.value })
                      }
                      required
                    />
                  </label>
                  <label>
                    مسیر دریافت مدل‌ها
                    <input
                      dir="ltr"
                      value={imageForm.modelsPath || "/models"}
                      onChange={(event) =>
                        updateForm("image", { modelsPath: event.target.value })
                      }
                      placeholder="/models"
                    />
                  </label>
                  <label>
                    مسیر تولید تصویر
                    <input
                      dir="ltr"
                      value={imageForm.imagePath || "/images/generations"}
                      onChange={(event) =>
                        updateForm("image", { imagePath: event.target.value })
                      }
                      placeholder="/images/generations"
                    />
                  </label>
                  <label>
                    API key تصویر{" "}
                    <span className="muted">(جدا از کلید چت)</span>
                    <input
                      dir="ltr"
                      type="password"
                      autoComplete="new-password"
                      placeholder={
                        activeImage?.configured
                          ? "کلید فعلی تصویر محفوظ است؛ برای تعویض وارد کنید"
                          : "کلید API تصویر"
                      }
                      value={imageForm.apiKey || ""}
                      onChange={(event) =>
                        updateForm("image", { apiKey: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    مدل تولید تصویر
                    <>
                      <input
                        dir="ltr"
                        list="image-model-options"
                        value={imageForm.model || ""}
                        onChange={(event) =>
                          updateForm("image", { model: event.target.value })
                        }
                        placeholder="شناسهٔ مدل تصویری"
                        required
                      />
                      <datalist id="image-model-options">
                        {imageModels.map((model) => (
                          <option key={model} value={model} />
                        ))}
                      </datalist>
                    </>
                  </label>
                  <div className="admin-actions">
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={busy}
                      onClick={() => fetchModels("image")}
                    >
                      {busy
                        ? "در حال دریافت…"
                        : imageModelsToken
                          ? `مدل‌های تصویر دریافت شد (${imageModels.length})`
                          : "دریافت مدل‌های تصویر"}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={busy}
                      onClick={() => registerManualModel("image")}
                    >
                      ثبت شناسهٔ مدل دستی
                    </button>
                    <button className="primary-btn" disabled={busy}>
                      {busy ? "در حال ذخیره…" : "ذخیره اتصال تصویر"}
                    </button>
                  </div>
                </form>
                <div className="provider-test-box image-test-box">
                  <h3>تست مستقل تولید تصویر</h3>
                  <p>
                    این آزمایش واقعاً درخواست ساخت تصویر می‌فرستد و ممکن است
                    هزینه داشته باشد.
                  </p>
                  <label>
                    شرح تصویر آزمایشی
                    <textarea
                      rows="3"
                      value={imageTestPrompt}
                      onChange={(event) =>
                        setImageTestPrompt(event.target.value)
                      }
                    />
                  </label>
                  <button
                    className="primary-btn test-btn"
                    disabled={busy}
                    onClick={() => test("image")}
                  >
                    {busy ? "در حال تست تصویر…" : "تولید تصویر آزمایشی"}
                  </button>
                  {imageTestOutput && (
                    <pre className="admin-output">{imageTestOutput}</pre>
                  )}
                  {activeImage?.configured && (
                    <p className="muted">
                      کلید تصویر روی سرور ثبت شده است؛ وضعیت:{" "}
                      {activeImage.verifiedAt ? "تست موفق" : "تست نشده"}{" "}
                      {activeImage.activeImage ? "· فعال" : "· هنوز فعال نشده"}
                    </p>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}
      {tab === "usage" && (
        <section className="admin-card">
          <h2>گزارش درخواست‌ها</h2>
          <p>
            {data?.usage?.length || 0} رخداد موفق/ناموفق از تست و درخواست‌های
            اصلی · تا زمان ری‌استارت فقط در حافظه می‌ماند؛ هزینه فقط اگر API
            ارائه‌دهنده برگرداند نمایش داده می‌شود.
          </p>
          <div className="admin-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>زمان</th>
                  <th>ارائه‌دهنده</th>
                  <th>مدل</th>
                  <th>عملیات</th>
                  <th>وضعیت</th>
                  <th>تاخیر</th>
                  <th>توکن ورودی/خروجی</th>
                  <th>هزینهٔ اعلام‌شده</th>
                </tr>
              </thead>
              <tbody>
                {(data?.usage || []).map((u, i) => (
                  <tr key={i}>
                    <td>{new Date(u.time).toLocaleString("fa-IR")}</td>
                    <td>{u.provider}</td>
                    <td dir="ltr">{u.model}</td>
                    <td>
                      {u.operation === "image-provider-test"
                        ? "تست مدل تصویر"
                        : u.operation === "provider-test"
                          ? "تست اتصال چت"
                          : u.operation === "source-answer"
                            ? "پرسش منبع"
                            : u.operation === "image-generation"
                              ? "تولید تصویر"
                              : "تولید سند"}
                    </td>
                    <td>{u.status}</td>
                    <td>{u.latencyMs} ms</td>
                    <td>
                      {u.promptTokens ?? "—"} / {u.completionTokens ?? "—"}
                    </td>
                    <td>{u.cost ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data?.usage?.length && (
              <p className="empty-admin">هنوز تستی ثبت نشده است.</p>
            )}
          </div>
        </section>
      )}
      {tab === "users" && (
        <div className="admin-grid">
          <section className="admin-card">
            <h2>افزودن کاربر</h2>
            <form className="admin-form" onSubmit={addUser}>
              <label>
                نام کاربری
                <input name="username" required minLength="3" />
              </label>
              <label>
                نام نمایشی
                <input name="name" />
              </label>
              <label>
                رمز عبور موقت
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength="10"
                />
              </label>
              <label>
                نقش
                <select name="role">
                  <option value="designer">طراح</option>
                  <option value="admin">مدیر</option>
                </select>
              </label>
              <button className="primary-btn">افزودن حساب</button>
            </form>
            <p className="muted">
              حساب محلی با رمز هش‌شده ساخته می‌شود و تا زمان خاموش‌شدن سرور باقی
              است؛ برای ماندگاری و مدیریت سازمانی باید به پایگاه‌داده/هویت‌سنج
              متصل شود.
            </p>
          </section>
          <section className="admin-card">
            <h2>فهرست کاربران</h2>
            {(data?.users || []).map((u) => (
              <div className="provider-row" key={u.username}>
                <b>{u.name}</b>
                <small>
                  {u.username} · {u.role}
                </small>
              </div>
            ))}
          </section>
        </div>
      )}
    </main>
  );
}

function ChatPage({
  project,
  logo,
  messages,
  prompt,
  setPrompt,
  busy,
  aiStatus,
  readOnly,
  attachments,
  onSend,
  onGenerateImage,
  onUpload,
  onRemoveAttachment,
  onOpenDocument,
  onExport,
  onPrint,
  onOutputChange,
  onBrandChange,
  onBrand,
  onTitleChange,
  brand,
}) {
  const [mode, setMode] = useState("ask");
  const isNew = !project.content.trim() && messages.length <= 1;
  const design = project.design || defaultDesign;
  const primary =
    design.colors?.find((color) => color.id === "primary")?.value || "#273975";
  const accent =
    design.colors?.find((color) => color.id === "accent")?.value || "#E5A865";
  return (
    <div className="chat-page">
      <div className="chat-page-head">
        <span className="chat-doc-kind">
          <i className="kind-dot" />
          قالب و خروجیِ همین گفتگو
        </span>
        <button className="chat-brand-shortcut" onClick={onBrand}>
          <Image size={14} /> قالب و هویت بصری این گفتگو
        </button>
      </div>
      <div className="chat-thread">
        {isNew ? (
          <div className="chat-welcome">
            <div className="chat-welcome-mark">
              <WandSparkles size={22} />
            </div>
            <h1>چی رو می‌خوای طراحی کنیم؟</h1>
            <p>
              خواسته‌ات را بنویس، متن یا فایل محتوا را اضافه کن و قالب مرجع را
              برای همین گفتگو بفرست. نقش‌نگار خروجی را بر اساس همان هویت بصری
              می‌سازد؛ بعد هم با چت اصلاحش می‌کنی.
            </p>
            <div className="welcome-status">
              <i />
              {aiStatus.available
                ? `مدل متصل: ${aiStatus.model || aiStatus.provider}`
                : "برای پاسخ هوشمند، ابتدا مدل را در سرور متصل کن."}
            </div>
          </div>
        ) : (
          <div className="chat-messages-main">
            {messages.map((message, index) => (
              <div
                className={`chat-line ${message.role}`}
                key={`${index}-${message.role}`}
              >
                <div className="line-avatar">
                  {message.role === "assistant" ? <Sparkles size={15} /> : "ش"}
                </div>
                <div className="chat-bubble">
                  <div className="chat-bubble-label">
                    {message.role === "assistant" ? "نقش‌نگار" : "شما"}
                  </div>
                  <div className="chat-message-text">{message.text}</div>
                  {typeof message.imageAssetId === "string" &&
                    /^[0-9a-f-]{36}$/i.test(message.imageAssetId) && (
                      <img
                        className="chat-generated-image"
                        src={`/api/assets/${encodeURIComponent(message.imageAssetId)}/content?inline=1`}
                        alt="تصویر تولیدشده برای این پروژه"
                        loading="lazy"
                      />
                    )}
                  {!!message.sources?.length && (
                    <div className="chat-evidence-citations">
                      <strong>پاسخ مستند به منابع پروژه</strong>
                      {message.sources.map((source) => (
                        <details
                          className="chat-evidence-source"
                          key={source.id}
                        >
                          <summary>
                            <span>{source.id}</span>
                            <b>{source.name}</b>
                            <small>{source.locator}</small>
                          </summary>
                          <p>{source.excerpt}</p>
                        </details>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {busy && (
          <div className="chat-line assistant">
            <div className="line-avatar">
              <Sparkles size={15} />
            </div>
            <div className="chat-bubble">
              {mode === "ask"
                ? "در حال جست‌وجوی منابع و ساخت پاسخ مستند…"
                : "دارم طراحی را آماده می‌کنم…"}
            </div>
          </div>
        )}
        {!!project.content.trim() && (
          <article
            className="chat-document-card"
            style={{ "--brand-primary": primary, "--brand-accent": accent }}
          >
            <div className="chat-document-header">
              <div className="chat-document-symbol">
                <FileText size={16} />
              </div>
              <div className="chat-document-name">
                <input
                  aria-label="نام سند"
                  value={project.docTitle}
                  readOnly={readOnly}
                  onChange={(event) => onTitleChange(event.target.value)}
                />
                <small>
                  {readOnly
                    ? "پیش‌نمایش فقط‌خواندنی · بدون ذخیره"
                    : "پیش‌نویس قابل ویرایش · ذخیره‌شده در فضای کاری"}
                </small>
              </div>
              <div className="chat-document-actions">
                {project.outputFormat !== "infographic" && (
                  <button className="word-action" onClick={onExport}>
                    <ArrowDownToLine size={13} /> Word
                  </button>
                )}
                <button onClick={onOpenDocument}>
                  <FileText size={13} /> ویرایش سند
                </button>
                {project.outputFormat !== "infographic" && (
                  <button onClick={onPrint}>
                    <ArrowDownToLine size={13} /> PDF
                  </button>
                )}
              </div>
            </div>
            <div className="chat-document-preview">
              {project.outputFormat === "infographic" ? (
                <InfographicPreview
                  projectId={project.id}
                  title={project.docTitle}
                  subtitle={project.subtitle}
                  content={project.content}
                  brand={brand}
                  readOnly={readOnly}
                  onLayoutChange={(infographicLayout) =>
                    onBrandChange({ infographicLayout })
                  }
                />
              ) : (
                <>
                  <BrandDocumentHeader
                    brand={brand}
                    logo={logo}
                    title={project.docTitle}
                    subtitle={project.subtitle}
                  />
                  <DocumentPreview
                    content={project.content}
                    style={brandStyle(brand)}
                  />
                </>
              )}
            </div>
            <div className="chat-document-footer">
              <span>هر تغییری خواستی، همین پایین بنویس.</span>
              <button onClick={onOpenDocument}>
                بازکردن و ویرایش مستقیم <ChevronLeft size={13} />
              </button>
            </div>
          </article>
        )}
      </div>
      <div className="chat-compose-area">
        <div className="compose-inner">
          <div className="chat-design-controls">
            <label className="output-picker">
              <span>نوع خروجی</span>
              <select
                value={project.outputFormat || "docx"}
                disabled={readOnly}
                onChange={(event) => onOutputChange(event.target.value)}
              >
                <option value="docx">سند قابل ویرایش</option>
                <option value="magazine">مجله</option>
                <option value="booklet">کتابچه</option>
                <option value="presentation">ارائه</option>
                <option value="web">صفحهٔ وب</option>
                <option value="social">محتوای شبکه‌های اجتماعی</option>
                <option value="infographic">اینفوگرافی برداری</option>
                <option value="custom">نوع دیگر…</option>
              </select>
            </label>
          </div>
          {!!attachments.length && (
            <div className="compose-attachments">
              {attachments.map((file) => (
                <div className="compose-file" key={file.id}>
                  <Paperclip size={12} />
                  <span>
                    {file.role === "template"
                      ? "قالب"
                      : file.role === "content"
                        ? "محتوا"
                        : "مرجع"}{" "}
                    · {file.name}
                    <small className="attachment-status">
                      {file.processingStatus === "template-ready"
                        ? "ساختار الگو استخراج شد"
                        : file.processingStatus === "text-ready"
                          ? "متن آمادهٔ استفاده"
                          : file.processingStatus === "vision-ready"
                            ? aiStatus.visionEnabled
                              ? "آمادهٔ تحلیل تصویری مدل"
                              : "ذخیره‌شده؛ تحلیل تصویری خاموش"
                            : file.processingStatus === "ocr-unavailable"
                              ? "موتور OCR در دسترس نیست"
                              : file.processingStatus === "unsupported"
                                ? "متن/چیدمان قابل استخراج نیست"
                                : file.processingStatus === "failed"
                                  ? "استخراج ناموفق"
                                  : "در انتظار پردازش"}
                    </small>
                  </span>
                  <button
                    aria-label="حذف پیوست"
                    disabled={readOnly}
                    onClick={() => onRemoveAttachment(file.id)}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="chat-compose-box">
            <div
              className="chat-mode-switch"
              role="group"
              aria-label="حالت دستیار"
            >
              <button
                type="button"
                className={mode === "ask" ? "selected" : ""}
                aria-pressed={mode === "ask"}
                disabled={readOnly}
                onClick={() => setMode("ask")}
              >
                <MessageSquareText size={14} /> پرسش از منابع
              </button>
              <button
                type="button"
                className={mode === "design" ? "selected" : ""}
                aria-pressed={mode === "design"}
                disabled={readOnly}
                onClick={() => setMode("design")}
              >
                <WandSparkles size={14} /> ساخت / ویرایش خروجی
              </button>
              <small>
                {mode === "ask"
                  ? `${attachments.filter((file) => ["text-ready", "template-ready"].includes(file.processingStatus)).length} منبع متنیِ آماده برای جست‌وجو`
                  : "تغییر سند فقط پس از مقایسه و تأیید شما اعمال می‌شود"}
              </small>
              {mode === "design" && (
                <button
                  className="default-design-button"
                  type="button"
                  disabled={busy || readOnly}
                  onClick={() => onSend("design", DEFAULT_DESIGN_INSTRUCTION)}
                  title="تحلیل مرجع، پرسیدن سؤال ضروری و طراحی کامل محتوا"
                >
                  <WandSparkles size={12} /> طراحی حرفه‌ای با تنظیم پیش‌فرض
                </button>
              )}
            </div>
            <textarea
              value={prompt}
              readOnly={readOnly}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (!readOnly && event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  onSend(mode);
                }
              }}
              placeholder={
                mode === "ask"
                  ? attachments.length
                    ? "از متن فایل‌های این پروژه بپرس؛ پاسخ با شناسهٔ منبع و صفحه می‌آید…"
                    : "برای پرسش مستند، اول فایل محتوا/منبع را پیوست کن…"
                  : project.content.trim()
                    ? "چه چیزی را در محتوا یا طراحی تغییر بدهم؟"
                    : "شرح بده چه چیزی طراحی شود؛ برای خروجیِ مبتنی بر واقعیت، منابع را هم پیوست کن…"
              }
              aria-label="پیام به دستیار"
            />
            <div className="chat-compose-tools">
              <button
                className="compose-tool"
                disabled={readOnly}
                onClick={() => onUpload("content")}
              >
                <Paperclip size={15} /> افزودن متن/محتوا
              </button>
              <button
                className="compose-tool"
                disabled={readOnly}
                onClick={() => onUpload("template")}
              >
                <Image size={15} /> افزودن قالب مرجع
              </button>
              <button className="compose-tool" onClick={onBrand}>
                <Image size={15} /> هویت بصری
              </button>
              <span className="compose-safety">
                <ShieldCheck size={12} />
                {!aiStatus.available
                  ? "متن تا اتصال مدل از دستگاه خارج نمی‌شود"
                  : aiStatus.visionEnabled
                    ? "متن و تصاویر قالب برای تحلیل به provider مدل ارسال می‌شوند"
                    : "متن استخراج‌شده ارسال می‌شود؛ تصویر قالب به مدل نمی‌رود"}
              </span>
              <button
                className="compose-tool image-generate-button"
                disabled={
                  !prompt.trim() || busy || readOnly || !aiStatus.imageAvailable
                }
                onClick={() => onGenerateImage(prompt)}
                title={
                  aiStatus.imageAvailable
                    ? `تولید تصویر با ${aiStatus.imageProvider}`
                    : "مدل تولید تصویر را مدیر باید در تنظیمات فعال کند"
                }
              >
                <Image size={15} /> تصویرسازی
              </button>
              <button
                className="chat-send"
                disabled={!prompt.trim() || busy || readOnly}
                onClick={() => onSend(mode)}
                aria-label="ارسال پیام"
              >
                <Send size={15} />
              </button>
            </div>
          </div>
          <p className="compose-caption">
            {aiStatus.available
              ? aiStatus.visionEnabled
                ? `درخواست با ${aiStatus.provider} پردازش می‌شود؛ متن استخراج‌شده و تصویرهای قالب برای تحلیل دیداری به provider فرستاده می‌شوند.`
                : `درخواست با ${aiStatus.provider} پردازش می‌شود؛ فقط متن استخراج‌شده ارسال می‌شود. تحلیل تصویری باید جداگانه در تنظیمات امن سرور فعال شود.`
              : "مدل هنوز وصل نیست. متن فایل‌های پشتیبانی‌شده محلی استخراج می‌شود، اما برای طراحی هوشمند باید provider را متصل کنی."}
          </p>
        </div>
      </div>
    </div>
  );
}

function renderInline(text) {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, index) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : (
        part
      ),
    );
}

function brandStyle(brand = {}) {
  const tokens = brandTokens(brand);
  return {
    "--brand-primary": tokens.primary,
    "--brand-secondary": tokens.secondary,
    "--brand-accent": tokens.accent,
    "--brand-surface": tokens.surface,
    "--brand-ink": tokens.ink,
    "--brand-font": tokens.font ? `"${tokens.font}", sans-serif` : "sans-serif",
  };
}

function BrandDocumentHeader({
  brand = {},
  logo = "",
  title = "",
  subtitle = "",
}) {
  const showIdentity = brand.name || brand.tagline || logo;
  return (
    <header className="brand-document-header" style={brandStyle(brand)}>
      {showIdentity && (
        <div className="brand-document-identity">
          {logo && <img src={logo} alt={`لوگوی ${brand.name || "برند"}`} />}
          <div>
            {brand.name && <strong>{brand.name}</strong>}
            {brand.tagline && <span>{brand.tagline}</span>}
          </div>
        </div>
      )}
      {title && <h1>{title}</h1>}
      {subtitle && <p>{subtitle}</p>}
    </header>
  );
}

function DocumentPreview({ content, style }) {
  const lines = content.split("\n");
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      blocks.push(<div className="preview-space" key={`space-${i}`} />);
      continue;
    }
    if (line.trim().startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i]
          .split("|")
          .slice(1, -1)
          .map((cell) => cell.trim());
        if (!cells.length || !cells.every((cell) => /^:?-{2,}:?$/.test(cell)))
          rows.push(cells);
        i++;
      }
      i--;
      if (rows.length) {
        blocks.push(
          <table className="document-table" key={`table-${i}`}>
            <thead>
              <tr>
                {rows[0].map((cell, index) => (
                  <th key={index}>{renderInline(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(1).map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, index) => (
                    <td key={index}>{renderInline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>,
        );
      }
      continue;
    }
    if (line.startsWith("- ")) {
      const list = [];
      while (i < lines.length && lines[i].startsWith("- "))
        list.push(lines[i++].slice(2));
      i--;
      blocks.push(
        <ul className="document-list" key={`list-${i}`}>
          {list.map((item, index) => (
            <li key={index}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (line.startsWith("### "))
      blocks.push(<h4 key={i}>{renderInline(line.slice(4))}</h4>);
    else if (line.startsWith("## "))
      blocks.push(<h3 key={i}>{renderInline(line.slice(3))}</h3>);
    else if (line.startsWith("# "))
      blocks.push(<h2 key={i}>{renderInline(line.slice(2))}</h2>);
    else blocks.push(<p key={i}>{renderInline(line)}</p>);
  }
  return (
    <div className="document-preview" dir="rtl" style={style}>
      {blocks}
    </div>
  );
}

function getContrast(hex) {
  if (!/^#[\da-f]{6}$/i.test(hex)) return 0;
  const channels = hex
    .slice(1)
    .match(/.{2}/g)
    .map((value) => parseInt(value, 16) / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
  const luminance =
    0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return (1.05 / (luminance + 0.05)).toFixed(1);
}

function BrandPage({
  logo,
  logoName,
  brand,
  readOnly,
  demoMode = false,
  onBrandChange,
  onUpload,
  onRemoveLogo,
  onBack,
}) {
  const [drafts, setDrafts] = useState({});
  const [copied, setCopied] = useState("");
  const updateColor = (id, updates) =>
    onBrandChange({
      colors: brand.colors.map((color) =>
        color.id === id ? { ...color, ...updates } : color,
      ),
    });
  const addColor = () => {
    if (brand.colors.length >= 8) return;
    onBrandChange({
      colors: [
        ...brand.colors,
        { id: `custom-${Date.now()}`, name: "رنگ جدید", value: "#6858CA" },
      ],
    });
  };
  const copyColor = async (color) => {
    try {
      await navigator.clipboard.writeText(color.value);
      setCopied(color.id);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
    }
  };
  return (
    <div className="brand-edit-page">
      <div className="brand-page-intro">
        <div>
          <span className="page-kicker">تنظیمات مختص همین گفتگو</span>
          <h1>قالب و هویت بصری</h1>
          <p>
            مرجع بصری، لوگو، رنگ‌ها و لحن این پروژه را مشخص کن؛ گفتگوهای دیگر
            تنظیمات مستقل خودشان را دارند.
          </p>
        </div>
        <div className="brand-intro-actions">
          <span className="brand-save-pill">
            <Check size={12} /> ذخیرهٔ خودکار
          </span>
          <button className="secondary-btn" onClick={onBack}>
            <MessageSquareText size={13} /> برگشت به گفتگو
          </button>
        </div>
      </div>
      <div className="brand-layout">
        <div>
          <section className="brand-card">
            <div className="brand-card-title">
              <div>
                <h2>مشخصات برند</h2>
                <p>این اطلاعات در سبک خروجی‌ها استفاده می‌شود.</p>
              </div>
            </div>
            <div className="brand-form-grid">
              <div className="brand-field">
                <label>نام برند</label>
                <input
                  disabled={readOnly}
                  value={brand.name}
                  onChange={(event) =>
                    onBrandChange({ name: event.target.value })
                  }
                  placeholder="نام کسب‌وکار"
                />
              </div>
              <div className="brand-field full">
                <label>شعار کوتاه</label>
                <input
                  disabled={readOnly}
                  value={brand.tagline}
                  onChange={(event) =>
                    onBrandChange({ tagline: event.target.value })
                  }
                  placeholder="قول برند شما به مخاطب"
                />
              </div>
              <div className="brand-field full">
                <label>لحن نوشتار</label>
                <select
                  disabled={readOnly}
                  value={brand.tone}
                  onChange={(event) =>
                    onBrandChange({ tone: event.target.value })
                  }
                >
                  <option>حرفه‌ای و صمیمی</option>
                  <option>رسمی و اداری</option>
                  <option>گرم و دوستانه</option>
                  <option>مینیمال و مستقیم</option>
                  <option>لوکس و ممتاز</option>
                </select>
              </div>
              <div className="brand-field full">
                <label>راهنمای استفاده / نکته‌های ثابت</label>
                <textarea
                  disabled={readOnly}
                  value={brand.notes}
                  onChange={(event) =>
                    onBrandChange({ notes: event.target.value })
                  }
                  placeholder="قواعد نوشتاری و طراحی که باید رعایت شوند"
                />
              </div>
            </div>
          </section>
          <section className="brand-card">
            <div className="brand-card-title">
              <div>
                <h2>لوگو</h2>
                <p>برای پیش‌نمایش و فایل Word استفاده می‌شود.</p>
              </div>
            </div>
            <div className="brand-logo-drop">
              {logo ? (
                <img src={logo} alt="لوگوی برند" />
              ) : (
                <div className="brand-logo-empty">
                  <Image size={23} />
                  <b>هنوز لوگویی اضافه نکردی</b>
                  <small>PNG یا JPEG · حداکثر ۱ مگابایت</small>
                </div>
              )}
            </div>
            <div className="brand-logo-buttons">
              <button
                className="secondary-btn"
                disabled={readOnly}
                onClick={onUpload}
              >
                <Image size={13} />
                {logo ? "جایگزینی لوگو" : "افزودن لوگو"}
              </button>
              {logo && (
                <button
                  className="brand-reset"
                  disabled={readOnly}
                  onClick={onRemoveLogo}
                >
                  حذف لوگو
                </button>
              )}
            </div>
            {logoName && (
              <div className="brand-logo-file">
                <Check size={12} />
                {logoName}
              </div>
            )}
          </section>
        </div>
        <div>
          <section className="brand-card">
            <div className="brand-card-title">
              <div>
                <h2>پالت رنگ برند</h2>
                <p>کد HEX را وارد کن یا رنگ‌گزین را باز کن.</p>
              </div>
              <button
                className="brand-reset"
                disabled={readOnly}
                onClick={() =>
                  onBrandChange({
                    colors: defaultDesign.colors.map((color) => ({ ...color })),
                  })
                }
              >
                بازنشانی
              </button>
            </div>
            <div className="brand-color-list">
              {brand.colors.map((color) => {
                const value = drafts[color.id] ?? color.value;
                const contrast = getContrast(color.value);
                return (
                  <div className="brand-color-row" key={color.id}>
                    <label
                      className="brand-color-swatch"
                      style={{
                        background: /^#[\da-f]{6}$/i.test(color.value)
                          ? color.value
                          : "#ffffff",
                      }}
                      title={`انتخاب ${color.name}`}
                    >
                      <input
                        disabled={readOnly}
                        type="color"
                        value={
                          /^#[\da-f]{6}$/i.test(color.value)
                            ? color.value
                            : "#ffffff"
                        }
                        onChange={(event) => {
                          setDrafts((prev) => ({
                            ...prev,
                            [color.id]: event.target.value.toUpperCase(),
                          }));
                          updateColor(color.id, {
                            value: event.target.value.toUpperCase(),
                          });
                        }}
                      />
                    </label>
                    <input
                      disabled={readOnly}
                      className="brand-color-name"
                      value={color.name}
                      aria-label="نام رنگ"
                      onChange={(event) =>
                        updateColor(color.id, { name: event.target.value })
                      }
                    />
                    <input
                      disabled={readOnly}
                      className="brand-color-hex"
                      value={value}
                      aria-label="کد HEX"
                      maxLength={7}
                      onChange={(event) => {
                        const next = event.target.value.toUpperCase();
                        setDrafts((prev) => ({ ...prev, [color.id]: next }));
                        if (/^#[\da-f]{6}$/i.test(next))
                          updateColor(color.id, { value: next });
                      }}
                      onBlur={() =>
                        setDrafts((prev) => {
                          const next = { ...prev };
                          delete next[color.id];
                          return next;
                        })
                      }
                    />
                    <span
                      className={`contrast-tag ${Number(contrast) >= 4.5 ? "good" : ""}`}
                      title="کنتراست روی سفید"
                    >
                      {contrast}:1
                    </span>
                    <button
                      className="color-remove"
                      title={copied === color.id ? "کپی شد" : "کپی کد رنگ"}
                      onClick={() => copyColor(color)}
                    >
                      {copied === color.id ? (
                        <Check size={13} />
                      ) : (
                        <ClipboardList size={13} />
                      )}
                    </button>
                    {color.id !== "primary" && (
                      <button
                        className="color-remove"
                        title="حذف رنگ"
                        disabled={readOnly}
                        onClick={() =>
                          onBrandChange({
                            colors: brand.colors.filter(
                              (item) => item.id !== color.id,
                            ),
                          })
                        }
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="brand-color-controls">
              <button
                onClick={addColor}
                disabled={readOnly || brand.colors.length >= 8}
              >
                <Plus size={13} /> افزودن رنگ{" "}
                {brand.colors.length >= 8 && "(حداکثر ۸)"}
              </button>
              <span>کنتراست رنگ‌ها روی زمینهٔ سفید</span>
            </div>
          </section>
          <div className="brand-footer-note">
            <ShieldCheck size={14} />
            رنگ و لوگو در پیش‌نمایش و خروجی‌های طراحی‌شده اعمال می‌شوند؛ TXT فقط
            نام و شعار برند را نگه می‌دارد.{" "}
            {demoMode
              ? "در پیش‌نمایش محلی، تغییرات ذخیره نمی‌شوند."
              : "تنظیمات در پایگاه دادهٔ فضای کاری ذخیره می‌شوند."}{" "}
            هنگام درخواست مدل، راهنمای متنی و متن منابع خوانا ارسال می‌شود؛ فایل
            لوگو و باینری‌ها ارسال نمی‌شوند.
          </div>
        </div>
      </div>
    </div>
  );
}

function formatUpdated(timestamp) {
  if (!timestamp || !Number.isFinite(Number(timestamp))) return "زمان نامشخص";
  return new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(Number(timestamp)));
}

function safeName(text) {
  return (
    (text || "document")
      .replace(/[\/:*?"<>|]/g, "")
      .trim()
      .replace(/\s+/g, "-") || "document"
  );
}
function parseTemplateLayout(extractedText = "") {
  const marker = extractedText.match(
    /\[rolenegar-template-layout:([A-Za-z0-9+/=]+)\]/,
  );
  if (!marker) return null;
  try {
    const bytes = Uint8Array.from(atob(marker[1]), (character) =>
      character.charCodeAt(0),
    );
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

async function getLogoDataUrl(project) {
  if (!project?.logo) return "";
  if (/^data:image\/(?:png|jpeg);base64,/.test(project.logo))
    return project.logo;
  try {
    const response = await fetch(project.logo, { credentials: "same-origin" });
    if (!response.ok) return "";
    const blob = await response.blob();
    if (!["image/png", "image/jpeg"].includes(blob.type)) return "";
    return await blobToDataUrl(blob);
  } catch {
    return "";
  }
}
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("خواندن فایل لوگو ناموفق بود."));
    reader.readAsDataURL(blob);
  });
}
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}
function escapeHtml(value) {
  return value.replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ],
  );
}

createRoot(document.getElementById("root")).render(<App />);
