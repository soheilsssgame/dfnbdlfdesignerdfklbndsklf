import React, { useEffect, useMemo, useRef, useState } from "react";
import "@fontsource-variable/vazirmatn";
import vazirmatnArabic from "@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2?inline";
import vazirmatnLatin from "@fontsource-variable/vazirmatn/files/vazirmatn-latin-wght-normal.woff2?inline";
import vazirmatnLatinExt from "@fontsource-variable/vazirmatn/files/vazirmatn-latin-ext-wght-normal.woff2?inline";
import { createRoot } from "react-dom/client";
import { buildApprovedDesignMemory } from "../approved-design-memory.mjs";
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
import {
  brandTokens,
  buildBrandedHtml,
  buildBrandedText,
} from "./documentExport.js";

const embeddedFonts = {
  arabic: vazirmatnArabic,
  latin: vazirmatnLatin,
  latinExt: vazirmatnLatinExt,
};

const defaultDesign = {
  name: "",
  tagline: "",
  font: "Vazirmatn",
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
    if (authPhase !== "ready") return;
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
  }, [projects, authPhase]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const patch = (updates, track = false) => {
    if (!active) return;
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
    if (!activeId) return;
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
  const handleUpload = async (files, role = uploadRole) => {
    if (!active || session.role === "viewer") return;
    for (const file of [...(files || [])]) {
      let reservedAssetId = "";
      try {
        const mediaType = file.type || "application/octet-stream";
        const reservation = await requestApi(
          `/api/projects/${active.id}/assets`,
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
        if (
          asset.role === "logo" &&
          active.logoAssetId &&
          active.logoAssetId !== asset.id
        ) {
          try {
            await requestApi(`/api/assets/${active.logoAssetId}`, {
              method: "DELETE",
            });
          } catch {}
        }
        setProjects((previous) =>
          previous.map((project) => {
            if (project.id !== active.id) return project;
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
  const applyPrompt = async (mode = "design") => {
    if (session.role === "viewer") return;
    const ask = prompt.trim();
    if (!ask || busy || pendingEdit || !active) return;
    const visualTemplate = (active.references || []).find(
      (asset) =>
        asset.role === "template" &&
        /\.(?:pdf|docx|png|jpe?g)$/i.test(asset.name || ""),
    );
    if (mode === "design" && /\.docx$/i.test(visualTemplate?.name || "")) {
      setNotice(
        "برای بازسازی وفادارِ چیدمان صفحات، فایل DOCX مرجع را به PDF تبدیل و نسخهٔ PDF را به‌عنوان قالب بارگذاری کن؛ متن و جدول‌های Word به‌تنهایی همهٔ ویژگی‌های دیداری صفحه را نشان نمی‌دهند.",
      );
      return;
    }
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
      const activeDesign = active.design || defaultDesign;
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
  const exportHtml = async () => {
    try {
      const logoData = await getLogoDataUrl(active);
      const activeDesign = active.design || defaultDesign;
      const html = buildBrandedHtml(
        active,
        activeDesign,
        logoData,
        embeddedFonts,
      );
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
      const activeDesign = active.design || defaultDesign;
      const html = buildBrandedHtml(
        active,
        activeDesign,
        logoData,
        embeddedFonts,
      );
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
          disabled={session.role === "viewer"}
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
            title="ساخت گفتگو"
            disabled={session.role === "viewer"}
          >
            <Plus size={15} />
          </button>
        </div>
        <div className="project-list">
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
            <span>فضای کاری سازمانی</span>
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
                ) : (
                  <Check size={12} />
                )}
              </span>
              {saving
                ? "در حال ذخیره"
                : saveError
                  ? "ذخیره‌سازی ناموفق"
                  : "ذخیره شد"}
            </div>
            <span
              className="workspace-user"
              title={session.user.email || session.user.name}
            >
              {session.user.name || session.user.email || session.role}
            </span>
            <button
              className="workspace-logout"
              onClick={logout}
              title="خروج از حساب سازمانی"
              aria-label="خروج"
            >
              <LogOut size={15} />
            </button>
          </div>
        </header>
        {!active ? (
          <div className="workspace-empty">
            <FileText size={28} />
            <h1>فضای کاری آماده است</h1>
            <p>برای این حساب هنوز پروژه‌ای وجود ندارد.</p>
            {session.role === "viewer" ? (
              <span>
                برای ساخت پروژه از مدیر فضای کاری دسترسی ویرایش بخواهید.
              </span>
            ) : (
              <button className="primary-btn" onClick={newProject}>
                <Plus size={16} /> ساخت اولین پروژه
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
                  <ShieldCheck size={13} /> ذخیرهٔ خودکار در پایگاه دادهٔ فضای
                  کاری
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
                  {` · فونت ${pendingEdit.nextDesign.font || "Vazirmatn"}`}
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
  return (
    <main className="auth-shell" dir="rtl">
      <section className="auth-card">
        <div className="auth-brand-mark">
          <WandSparkles size={20} />
        </div>
        <span className="page-kicker">فضای کاری سازمانی</span>
        <h1>ورود به نقش‌نگار</h1>
        <p>{pending ? "در حال بررسی اتصال هویت‌سنج و فضای کاری…" : message}</p>
        {!pending && (
          <div className="auth-services">
            <ServiceStatus
              label="هویت سازمانی"
              ready={health?.authConfigured}
            />
            <ServiceStatus label="پایگاه داده" ready={health?.databaseReady} />
            <ServiceStatus
              label="فضای امن فایل"
              ready={health?.storageConfigured}
            />
          </div>
        )}
        {pending ? (
          <LoaderCircle className="auth-spinner" size={20} />
        ) : configured ? (
          <a className="primary-btn auth-login" href="/api/auth/login">
            ورود با SSO سازمانی
          </a>
        ) : (
          <button className="secondary-btn auth-retry" onClick={onRetry}>
            بررسی دوبارهٔ سرویس‌ها
          </button>
        )}
        <small>
          پروژه و فایل آزمایشی وجود ندارد؛ ورود فقط از مسیر هویت‌سنج
          پیکربندی‌شده انجام می‌شود.
        </small>
      </section>
    </main>
  );
}
function ServiceStatus({ label, ready }) {
  return (
    <div className={`auth-service ${ready ? "ready" : "not-ready"}`}>
      <span>{ready ? <Check size={13} /> : <X size={13} />}</span>
      {label}
      <b>{ready ? "آماده" : "پیکربندی‌نشده"}</b>
    </div>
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
                <small>پیش‌نویس قابل ویرایش · ذخیره‌شده در فضای کاری</small>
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
            <label className="output-picker chat-font-picker">
              <span>فونت</span>
              <select
                value={brand.font || "Vazirmatn"}
                disabled={readOnly}
                onChange={(event) =>
                  onBrandChange({ font: event.target.value })
                }
                aria-label="فونت خروجی همین گفتگو"
              >
                <option value="Vazirmatn">وزیرمتن</option>
                <option value="Tahoma">Tahoma</option>
                <option value="Arial">Arial</option>
                {brand.customFontName && (
                  <option value={brand.customFontName}>
                    {brand.customFontName} · بارگذاری‌شده
                  </option>
                )}
              </select>
            </label>
            <label className="output-picker chat-font-upload">
              <span>
                {brand.customFontName ? "جایگزینی فونت" : "بارگذاری فونت"}
              </span>
              <input
                type="file"
                accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf"
                disabled={readOnly}
                aria-label="بارگذاری فایل فونت برای این گفتگو"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  if (file.size > 2 * 1024 * 1024) {
                    window.alert("حجم فایل فونت باید حداکثر ۲ مگابایت باشد.");
                    event.target.value = "";
                    return;
                  }
                  const extension = file.name.split(".").pop()?.toLowerCase();
                  const formats = {
                    woff2: ["font/woff2", "woff2"],
                    woff: ["font/woff", "woff"],
                    ttf: ["font/ttf", "truetype"],
                    otf: ["font/otf", "opentype"],
                  };
                  if (!formats[extension]) {
                    window.alert(
                      "فقط فایل‌های WOFF2، WOFF، TTF و OTF پذیرفته می‌شوند.",
                    );
                    event.target.value = "";
                    return;
                  }
                  const reader = new FileReader();
                  reader.onload = () => {
                    const customFontName =
                      file.name
                        .replace(/\.[^.]+$/, "")
                        .replace(/[^\p{L}\p{N} _-]/gu, "")
                        .trim()
                        .slice(0, 48) || "فونت سفارشی";
                    const base64 = String(reader.result).split(",").pop();
                    onBrandChange({
                      font: customFontName,
                      customFontName,
                      customFontData: `data:${formats[extension][0]};base64,${base64}`,
                      customFontFormat: formats[extension][1],
                    });
                  };
                  reader.readAsDataURL(file);
                  event.target.value = "";
                }}
              />
            </label>
            {/^[\p{L}\p{N} _-]{1,48}$/u.test(brand.customFontName || "") &&
              /^data:font\/(?:woff2|woff|ttf|otf);base64,[A-Za-z0-9+/=]+$/.test(
                brand.customFontData || "",
              ) && (
                <style>{`@font-face{font-family:"${brand.customFontName}";src:url("${brand.customFontData}") format("${brand.customFontFormat || "woff2"}");font-display:swap}`}</style>
              )}
            <span className="chat-design-hint">
              فونت دلخواه از همین‌جا بارگذاری می‌شود؛ HTML فونت را همراه خود
              دارد، اما Word ممکن است به نصب آن روی دستگاه نیاز داشته باشد.
            </span>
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
    "--brand-font":
      tokens.font === "Vazirmatn"
        ? '"Vazirmatn Variable", Tahoma, Arial, sans-serif'
        : `"${tokens.font}", Tahoma, Arial, sans-serif`,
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
              <div className="brand-field">
                <label>فونت فارسی</label>
                <select
                  disabled={readOnly}
                  value={brand.font}
                  onChange={(event) =>
                    onBrandChange({ font: event.target.value })
                  }
                >
                  <option>Vazirmatn</option>
                  <option>Tahoma</option>
                  <option>Arial</option>
                  {brand.customFontName && (
                    <option value={brand.customFontName}>
                      {brand.customFontName} · بارگذاری‌شده
                    </option>
                  )}
                </select>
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
            رنگ، فونت و لوگو در پیش‌نمایش، Word، HTML و چاپ/PDF اعمال می‌شوند؛
            TXT فقط نام و شعار برند را نگه می‌دارد. تنظیمات در پایگاه دادهٔ فضای
            کاری ذخیره می‌شوند. هنگام درخواست مدل، راهنمای متنی و متن منابع
            خوانا ارسال می‌شود؛ فایل لوگو و باینری‌ها ارسال نمی‌شوند.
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
