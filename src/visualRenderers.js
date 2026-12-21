function safeMermaidLabel(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[<>"'`{}|;\\]/g, " ")
    .replace(/[\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function buildMermaidFlowchart(relations) {
  const nodeIds = new Map();
  const nodeId = (raw) => {
    const label = safeMermaidLabel(raw);
    const key = label.toLocaleLowerCase("fa-IR");
    if (!nodeIds.has(key)) nodeIds.set(key, `node${nodeIds.size + 1}`);
    return `${nodeIds.get(key)}["${label || "بدون عنوان"}"]`;
  };
  const edges = (relations || []).map((relation) => {
    const from = nodeId(relation.from);
    const to = nodeId(relation.to);
    const label = safeMermaidLabel(relation.label);
    return label ? `${from} -->|${label}| ${to}` : `${from} --> ${to}`;
  });
  return `flowchart TD\n${edges.join("\n")}`;
}

export function buildNumericChartOption(data, primary = "#273975", accent = "#E5A865") {
  const values = Array.isArray(data?.values) ? data.values : [];
  if (values.length < 2 || values.some((item) => !Number.isFinite(item.value)))
    throw new Error("نمودار فقط با دست‌کم دو مقدار عددی معتبر از جدول ساخته می‌شود.");
  return {
    animation: false,
    aria: { enabled: true, decal: { show: true } },
    textStyle: {
      fontFamily: '"Vazirmatn Variable", Tahoma, sans-serif',
      color: "#252B40",
    },
    grid: { left: 54, right: 28, top: 24, bottom: 84, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: {
      type: "category",
      data: values.map((item) => String(item.label)),
      axisTick: { alignWithLabel: true },
      axisLabel: {
        interval: 0,
        hideOverlap: true,
        rotate: values.length > 5 ? 28 : 0,
        fontFamily: '"Vazirmatn Variable", Tahoma, sans-serif',
      },
      axisLine: { lineStyle: { color: "#D9DDE8" } },
    },
    yAxis: {
      type: "value",
      min: 0,
      axisLabel: { fontFamily: '"Vazirmatn Variable", Tahoma, sans-serif' },
      splitLine: { lineStyle: { color: "#EEF0F5", type: "dashed" } },
    },
    series: [
      {
        type: "bar",
        name: String(data.desc || "مقدار"),
        data: values.map((item) => item.value),
        barMaxWidth: 52,
        itemStyle: { color: primary, borderRadius: [7, 7, 0, 0] },
        label: {
          show: true,
          position: "top",
          color: "#555B70",
          fontFamily: '"Vazirmatn Variable", Tahoma, sans-serif',
        },
        emphasis: { itemStyle: { color: accent } },
      },
    ],
  };
}
