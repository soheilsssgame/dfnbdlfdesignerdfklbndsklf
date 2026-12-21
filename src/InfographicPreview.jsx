import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FileImage,
  LoaderCircle,
  Printer,
  Sparkles,
} from "lucide-react";
import {
  createInfographicSpec,
  INFOGRAPHIC_LAYOUTS,
  infographicFilename,
} from "./infographicSpec.js";
import {
  buildMermaidFlowchart,
  buildNumericChartOption,
} from "./visualRenderers.js";
import "./infographic.css";

function brandColor(brand, id, fallback) {
  const value = brand?.colors?.find((color) => color.id === id)?.value;
  return /^#[\da-f]{6}$/i.test(value || "") ? value : fallback;
}

function dataUrlBlob(dataUrl, type) {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) throw new Error("فایل خروجی معتبر نیست.");
  const metadata = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  const bytes = metadata.includes(";base64")
    ? Uint8Array.from(atob(body), (character) => character.charCodeAt(0))
    : new TextEncoder().encode(decodeURIComponent(body));
  return new Blob([bytes], { type });
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function disposeRenderer(instance) {
  if (typeof instance?.destroy === "function") instance.destroy();
  else instance?.dispose?.();
}

function svgDataUrl(container) {
  const svg = container?.querySelector("svg");
  if (!svg) throw new Error("خروجی SVG برای ذخیره پیدا نشد.");
  const clone = svg.cloneNode(true);
  if (!clone.getAttribute("xmlns"))
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const box = svg.viewBox?.baseVal;
  const width = Number.parseFloat(svg.getAttribute("width")) || box?.width || 1000;
  const height = Number.parseFloat(svg.getAttribute("height")) || box?.height || 700;
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.removeAttribute("max-width");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    new XMLSerializer().serializeToString(clone),
  )}`;
}

function rasterizeSvg(dataUrl, dpr = 2) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.max(1, Math.min(3, Number(dpr) || 2));
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(image.naturalWidth * scale);
      canvas.height = Math.ceil(image.naturalHeight * scale);
      const context = canvas.getContext("2d");
      if (!context) return reject(new Error("ساخت تصویر PNG ممکن نشد."));
      context.fillStyle = "#FFFFFF";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/png"));
    };
    image.onerror = () => reject(new Error("رسترکردن SVG به PNG ناموفق بود."));
    image.src = dataUrl;
  });
}

export default function InfographicPreview({
  projectId,
  title,
  subtitle,
  content,
  brand,
  readOnly = false,
  onLayoutChange,
}) {
  const containerRef = useRef(null);
  const instanceRef = useRef(null);
  const renderIdRef = useRef(`rolenegar-${Math.random().toString(36).slice(2)}`);
  const [localLayout, setLocalLayout] = useState(
    brand?.infographicLayout || "auto",
  );
  useEffect(() => {
    setLocalLayout(
      INFOGRAPHIC_LAYOUTS.some(
        (option) => option.id === brand?.infographicLayout,
      )
        ? brand.infographicLayout
        : "auto",
    );
  }, [projectId, brand?.infographicLayout]);
  const [phase, setPhase] = useState("loading");
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const spec = useMemo(
    () =>
      createInfographicSpec({ title, subtitle, content, layout: localLayout }),
    [title, subtitle, content, localLayout],
  );
  const fontIsSupported = [
    "Vazirmatn",
    "Vazirmatn Variable",
    "Tahoma",
    "Arial",
  ].includes(brand?.font || "Vazirmatn");
  const warnings = [
    ...spec.warnings,
    ...(!fontIsSupported
      ? [
          `فونت «${brand.font}» در این renderer پشتیبانی نشده؛ پیش‌نمایش با وزیرمتن ساخته می‌شود.`,
        ]
      : []),
  ];
  const primary = brandColor(brand, "primary", "#273975");
  const accent = brandColor(brand, "accent", "#E5A865");
  const palette = [
    primary,
    accent,
    brandColor(brand, "secondary", "#7967D8"),
    brandColor(brand, "surface", "#EFF2FC"),
    "#4A6A72",
    "#C85D4A",
  ];

  useEffect(() => {
    let cancelled = false;
    setPhase(spec.itemCount ? "loading" : "empty");
    setError("");
    disposeRenderer(instanceRef.current);
    instanceRef.current = null;
    containerRef.current?.replaceChildren();
    if (!spec.itemCount || !containerRef.current) return undefined;

    const render = async () => {
      try {
        if (spec.layout === "diagram") {
          const { default: mermaid } = await import("mermaid");
          if (cancelled || !containerRef.current) return;
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            theme: "base",
            flowchart: { htmlLabels: true, curve: "basis", useMaxWidth: true },
            themeVariables: {
              fontFamily: '"Vazirmatn Variable", Tahoma, sans-serif',
              primaryColor: "#FFFFFF",
              primaryTextColor: "#252B40",
              primaryBorderColor: primary,
              lineColor: accent,
              secondaryColor: "#F1F3FA",
              tertiaryColor: "#FFF8EF",
              edgeLabelBackground: "#FFFFFF",
            },
          });
          const result = await mermaid.render(
            renderIdRef.current,
            buildMermaidFlowchart(spec.data.relations),
          );
          if (cancelled || !containerRef.current) return;
          containerRef.current.innerHTML = result.svg;
          instanceRef.current = {
            toDataURL: async ({ type, dpr } = {}) => {
              const source = svgDataUrl(containerRef.current);
              return type === "svg" ? source : rasterizeSvg(source, dpr);
            },
            destroy: () => containerRef.current?.replaceChildren(),
          };
          setPhase("ready");
          return;
        }

        if (spec.layout === "chart") {
          const [core, charts, components, renderers] = await Promise.all([
            import("echarts/core"),
            import("echarts/charts"),
            import("echarts/components"),
            import("echarts/renderers"),
          ]);
          if (cancelled || !containerRef.current) return;
          core.use([
            charts.BarChart,
            components.GridComponent,
            components.TooltipComponent,
            components.AriaComponent,
            renderers.SVGRenderer,
          ]);
          const chart = core.init(containerRef.current, null, {
            renderer: "svg",
            width: "auto",
            height: 510,
          });
          chart.setOption(
            buildNumericChartOption(spec.data, primary, accent),
          );
          instanceRef.current = {
            toDataURL: async ({ type, dpr } = {}) =>
              chart.getDataURL({
                type: type === "svg" ? "svg" : "png",
                pixelRatio: dpr || 2,
                backgroundColor: "#FFFFFF",
              }),
            dispose: () => chart.dispose(),
          };
          setPhase("ready");
          return;
        }

        const {
          Infographic,
          getFonts,
          registerFont,
          setDefaultFont,
          unregisterFont,
        } = await import("@antv/infographic");
        if (cancelled || !containerRef.current) return;
        const preferredFont =
          brand?.font === "Arial" || brand?.font === "Tahoma"
            ? brand.font
            : "Vazirmatn Variable";
        for (const font of getFonts()) unregisterFont(font.fontFamily);
        if (preferredFont === "Vazirmatn Variable") {
          registerFont({
            fontFamily: preferredFont,
            name: "وزیرمتن",
            baseUrl: window.location.origin,
            fontWeight: {
              regular: "/infographic-fonts/result.css",
              bold: "/infographic-fonts/result.css",
            },
          });
        }
        setDefaultFont(preferredFont);
        const instance = new Infographic({
          container: containerRef.current,
          width: "100%",
          height: 510,
          padding: 32,
          editable: false,
          theme: "light",
          svg: { style: { direction: "rtl" } },
          themeConfig: {
            colorBg: "#FFFFFF",
            colorPrimary: primary,
            palette,
            base: { text: { "font-family": preferredFont } },
          },
        });
        instance.on("error", (problem) => {
          if (!cancelled) {
            const message = Array.isArray(problem)
              ? problem.map((item) => item.message || String(item)).join(" · ")
              : problem?.message || "ساخت اینفوگرافی انجام نشد.";
            setError(message);
            setPhase("error");
          }
        });
        instance.render({
          container: containerRef.current,
          width: "100%",
          height: 510,
          padding: 32,
          template: spec.template,
          data: spec.data,
          theme: "light",
          svg: { style: { direction: "rtl" } },
          themeConfig: {
            colorBg: "#FFFFFF",
            colorPrimary: primary,
            palette,
            base: { text: { "font-family": preferredFont } },
          },
          editable: false,
        });
        if (cancelled) {
          instance.destroy();
          return;
        }
        if (!instance.rendered)
          throw new Error("قالب اینفوگرافی قابل رندر نیست.");
        instanceRef.current = instance;
        setPhase("ready");
      } catch (problem) {
        if (!cancelled) {
          setError(problem?.message || "ساخت اینفوگرافی با خطا روبه‌رو شد.");
          setPhase("error");
        }
      }
    };
    render();
    return () => {
      cancelled = true;
      disposeRenderer(instanceRef.current);
      instanceRef.current = null;
    };
  }, [spec, primary, accent, brand?.font, palette.join("|")]);

  const changeLayout = (layout) => {
    setLocalLayout(layout);
    onLayoutChange?.(layout);
  };

  const exportFile = async (format) => {
    if (!instanceRef.current || exporting) return;
    setExporting(true);
    try {
      const type = format === "svg" ? "svg" : "png";
      const dataUrl = await instanceRef.current.toDataURL(
        type === "svg"
          ? { type: "svg", embedResources: true }
          : { type: "png", dpr: 2 },
      );
      const mime = type === "svg" ? "image/svg+xml;charset=utf-8" : "image/png";
      const blob = dataUrlBlob(dataUrl, mime);
      saveBlob(blob, `${infographicFilename(title)}.${type}`);
      setError("");
    } catch (problem) {
      setError(problem?.message || "خروجی اینفوگرافی ساخته نشد.");
    } finally {
      setExporting(false);
    }
  };

  const printSvg = async () => {
    if (!instanceRef.current || exporting) return;
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setError("برای چاپ، اجازهٔ بازشدن پنجرهٔ جدید را بده.");
      return;
    }
    printWindow.opener = null;
    setExporting(true);
    try {
      const dataUrl = await instanceRef.current.toDataURL({
        type: "svg",
        embedResources: true,
      });
      const svgBlob = dataUrlBlob(dataUrl, "image/svg+xml;charset=utf-8");
      const imageUrl = URL.createObjectURL(svgBlob);
      const safeTitle = String(title || "اینفوگرافیک").replace(/[<>]/g, "");
      printWindow.document.title = safeTitle;
      const style = printWindow.document.createElement("style");
      style.textContent =
        "@page{size:A4 portrait;margin:12mm}html,body{margin:0;width:100%;height:100%;font-family:Arial,sans-serif}body{display:grid;place-items:center}img{display:block;width:100%;height:auto;max-height:calc(100vh - 24mm);object-fit:contain}@media print{img{max-height:calc(100vh - 24mm)}}";
      const image = printWindow.document.createElement("img");
      image.alt = safeTitle;
      image.src = imageUrl;
      printWindow.document.head.append(style);
      printWindow.document.body.append(image);
      image.onload = () => {
        printWindow.focus();
        printWindow.print();
      };
      printWindow.onafterprint = () => {
        URL.revokeObjectURL(imageUrl);
        printWindow.close();
      };
      setError("");
    } catch (problem) {
      printWindow.close();
      setError(problem?.message || "آماده‌سازی چاپ انجام نشد.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="infographic-card" aria-label="پیش‌نمایش اینفوگرافی">
      <div className="infographic-card-head">
        <div className="infographic-card-title">
          <span className="infographic-icon">
            <Sparkles size={15} />
          </span>
          <div>
            <strong>اینفوگرافی برداری</strong>
            <small>بر پایهٔ محتوای سند · متن کامل تغییر نمی‌کند</small>
          </div>
        </div>
        <div className="infographic-export-actions">
          <button
            disabled={phase !== "ready" || exporting}
            onClick={() => exportFile("svg")}
          >
            {exporting ? (
              <LoaderCircle size={14} className="infographic-spin" />
            ) : (
              <Download size={14} />
            )}
            SVG برداری
          </button>
          <button
            disabled={phase !== "ready" || exporting}
            onClick={() => exportFile("png")}
          >
            <FileImage size={14} /> PNG
          </button>
          <button
            disabled={phase !== "ready" || exporting}
            onClick={printSvg}
          >
            <Printer size={14} /> چاپ / PDF
          </button>
        </div>
      </div>
      <div
        className="infographic-layout-picker"
        role="group"
        aria-label="نوع چیدمان اینفوگرافی"
      >
        {INFOGRAPHIC_LAYOUTS.map((option) => {
          const disabled =
            (option.id === "chart" &&
              (spec.sourceTable?.values?.length || 0) < 2) ||
            (option.id === "diagram" &&
              (spec.sourceTable?.relations?.length || 0) < 2);
          return (
            <button
              key={option.id}
              type="button"
              className={localLayout === option.id ? "selected" : ""}
              aria-pressed={localLayout === option.id}
              disabled={disabled || readOnly}
              title={
                disabled
                  ? option.id === "chart"
                    ? "برای نمودار، یک جدول با دست‌کم دو ردیف عددی وارد کن."
                    : "برای نمودار ارتباطی، جدول «از / به» با دست‌کم دو رابطه وارد کن."
                  : option.description
              }
              onClick={() => changeLayout(option.id)}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      {warnings.length > 0 && (
        <ul className="infographic-warnings">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      {phase === "loading" && (
        <div className="infographic-state">
          <LoaderCircle className="infographic-spin" size={20} /> در حال ساخت
          پیش‌نمایش برداری…
        </div>
      )}
      {phase === "empty" && (
        <div className="infographic-state">
          برای ساخت تصویر اطلاعاتی، اول محتوای سند را اضافه کن.
        </div>
      )}
      {phase === "error" && (
        <div className="infographic-error" role="alert">
          {error}
        </div>
      )}
      <div
        className={`infographic-canvas ${["ready", "loading"].includes(phase) ? "is-visible" : ""}`}
        ref={containerRef}
        dir="ltr"
        aria-label={title || "اینفوگرافی تولیدشده"}
        style={{ "--infographic-primary": primary, "--infographic-accent": accent }}
      />
      {error && phase !== "error" && (
        <p className="infographic-error" role="alert">
          {error}
        </p>
      )}
      <p className="infographic-footnote">
        عددها فقط زمانی به نمودار تبدیل می‌شوند که در جدول منبعِ این پروژه آمده
        باشند. SVG متن و شکل‌ها را برداری نگه می‌دارد.
      </p>
    </section>
  );
}
