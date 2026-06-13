"use client";

import { AlertTriangle, Calculator, CheckCircle2, FileDown, RefreshCw, Sparkles, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import type { AiMaterialSuggestion } from "@/lib/ai/deepseekMaterialReview";
import type {
  AppIssue,
  Cabinet,
  CadParseResult,
  HardwareItem,
  MaterialTakeoffItem,
  Panel,
  PriceListItem,
  PriceListParseResult,
  ProjectInfo,
  QuoteLine,
  QuoteResult
} from "@/lib/domain/types";
import { quoteCategoryLabels } from "@/lib/domain/labels";

type ParseResponse = {
  cad?: CadParseResult;
  priceList?: PriceListParseResult;
  errors?: AppIssue[];
  warnings?: AppIssue[];
};

type AiReviewResponse = {
  suggestions?: AiMaterialSuggestion[];
  warnings?: AppIssue[];
  errors?: AppIssue[];
  model?: string;
};

const numericCabinetFields = new Set<keyof Cabinet>(["width", "height", "depth", "quantity"]);
const numericPanelFields = new Set<keyof Panel>(["length", "width", "thickness", "quantity"]);
const numericHardwareFields = new Set<keyof HardwareItem>(["quantity"]);
const numericPriceFields = new Set<keyof PriceListItem>(["unitPrice"]);
const numericMaterialTakeoffFields = new Set<keyof MaterialTakeoffItem>(["quantity", "lengthMm", "widthMm", "heightMm", "thicknessMm"]);

const materialKindOptions = [
  { value: "panel", label: "板件" },
  { value: "hardware", label: "五金" },
  { value: "accessory", label: "配件" },
  { value: "note", label: "备注" }
];

const materialStatusOptions = [
  { value: "matched", label: "已匹配" },
  { value: "unconfirmed", label: "材料待确认" },
  { value: "not_required", label: "无需材料" }
];

const materialUnitOptions = [
  { value: "pcs", label: "pcs" },
  { value: "m", label: "m" },
  { value: "m2", label: "m2" },
  { value: "item", label: "item" }
];

const confidenceOptions = [
  { value: "high", label: "高" },
  { value: "medium", label: "中" },
  { value: "low", label: "低" }
];

export function QuoteWorkspace() {
  const [projectInfo, setProjectInfo] = useState<ProjectInfo>({
    projectName: "样例全屋定制项目",
    customerName: "",
    quoteDate: todayString(),
    address: "",
    remark: ""
  });
  const [cadFile, setCadFile] = useState<File | null>(null);
  const [priceListFile, setPriceListFile] = useState<File | null>(null);
  const [cabinets, setCabinets] = useState<Cabinet[]>([]);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [hardware, setHardware] = useState<HardwareItem[]>([]);
  const [materialTakeoff, setMaterialTakeoff] = useState<MaterialTakeoffItem[]>([]);
  const [priceListItems, setPriceListItems] = useState<PriceListItem[]>([]);
  const [issues, setIssues] = useState<AppIssue[]>([]);
  const [quote, setQuote] = useState<QuoteResult | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isQuoting, setIsQuoting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingMaterials, setIsExportingMaterials] = useState(false);
  const [isAiReviewing, setIsAiReviewing] = useState(false);

  const canQuote = priceListItems.length > 0 && (panels.length > 0 || hardware.length > 0);
  const quoteErrors = quote?.errors ?? [];
  const quoteWarnings = quote?.warnings ?? [];
  const allIssues = useMemo(() => [...issues, ...quoteErrors, ...quoteWarnings], [issues, quoteErrors, quoteWarnings]);

  async function handleParse() {
    if (!cadFile) {
      setIssues([
        {
          severity: "error",
          code: "UPLOAD_REQUIRED",
          message: "请先选择 DWG 或 DXF 图纸。"
        }
      ]);
      return;
    }

    setIsParsing(true);
    setQuote(null);
    setCabinets([]);
    setPanels([]);
    setHardware([]);
    setMaterialTakeoff([]);
    setPriceListItems([]);
    try {
      const formData = new FormData();
      formData.append("cadFile", cadFile);
      if (priceListFile) {
        formData.append("priceListFile", priceListFile);
      }
      const response = await fetch("/api/parse", {
        method: "POST",
        body: formData
      });
      const data = (await response.json()) as ParseResponse;
      setIssues([...(data.errors ?? []), ...(data.warnings ?? [])]);
      if (data.cad) {
        setCabinets(data.cad.cabinets);
        setPanels(data.cad.panels);
        setHardware(data.cad.hardware);
        setMaterialTakeoff(data.cad.materialTakeoff);
      }
      if (data.priceList) {
        setPriceListItems(data.priceList.items);
      }
    } catch {
      setIssues([
        {
          severity: "error",
          code: "PARSE_REQUEST_FAILED",
          message: "解析请求失败。"
        }
      ]);
    } finally {
      setIsParsing(false);
    }
  }

  async function handleQuote() {
    setIsQuoting(true);
    try {
      const response = await fetch("/api/quote", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          projectInfo,
          cabinets,
          panels,
          hardware,
          priceListItems
        })
      });
      const data = await response.json();
      if (!response.ok) {
        setIssues(data.errors ?? []);
        return;
      }
      setQuote(data as QuoteResult);
      setIssues([]);
    } catch {
      setIssues([
        {
          severity: "error",
          code: "QUOTE_REQUEST_FAILED",
          message: "报价请求失败。"
        }
      ]);
    } finally {
      setIsQuoting(false);
    }
  }

  async function handleAiReview() {
    if (materialTakeoff.length === 0) return;

    setIsAiReviewing(true);
    try {
      const response = await fetch("/api/ai/material-review", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          projectName: projectInfo.projectName,
          materialTakeoff
        })
      });
      const data = (await response.json()) as AiReviewResponse;
      const aiIssues = [...(data.errors ?? []), ...(data.warnings ?? [])];

      if (!response.ok) {
        setIssues((current) => [...current.filter((issue) => !issue.code.startsWith("AI_")), ...aiIssues]);
        return;
      }

      const suggestionsById = new Map((data.suggestions ?? []).map((suggestion) => [suggestion.id, suggestion]));
      setMaterialTakeoff((current) =>
        current.map((item) => {
          const suggestion = suggestionsById.get(item.id);
          if (!suggestion) return item;

          return {
            ...item,
            materialHint: suggestion.materialHint ?? item.materialHint,
            spec: suggestion.spec ?? item.spec,
            lengthMm: suggestion.lengthMm ?? item.lengthMm,
            widthMm: suggestion.widthMm ?? item.widthMm,
            heightMm: suggestion.heightMm ?? item.heightMm,
            thicknessMm: suggestion.thicknessMm ?? item.thicknessMm,
            materialStatus: suggestion.materialStatus ?? item.materialStatus,
            confidence: suggestion.confidence ?? item.confidence,
            note: mergeAiNote(item.note, suggestion.note)
          };
        })
      );
      setQuote(null);
      setIssues((current) => [...current.filter((issue) => !issue.code.startsWith("AI_")), ...(data.warnings ?? [])]);
    } catch {
      setIssues((current) => [
        ...current.filter((issue) => !issue.code.startsWith("AI_")),
        {
          severity: "error",
          code: "AI_REVIEW_REQUEST_FAILED",
          message: "AI 材料复核请求失败。"
        }
      ]);
    } finally {
      setIsAiReviewing(false);
    }
  }

  async function handleExport() {
    if (!quote || quote.errors.length > 0) return;
    setIsExporting(true);
    try {
      const response = await fetch("/api/export", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          quote,
          cabinets,
          panels,
          hardware,
          materialTakeoff
        })
      });
      if (!response.ok) {
        const data = await response.json();
        setIssues(data.errors ?? []);
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${projectInfo.projectName || "cad-quote"}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setIssues([
        {
          severity: "error",
          code: "EXPORT_REQUEST_FAILED",
          message: "导出请求失败。"
        }
      ]);
    } finally {
      setIsExporting(false);
    }
  }

  async function handleMaterialExport() {
    if (materialTakeoff.length === 0) return;
    setIsExportingMaterials(true);
    try {
      const response = await fetch("/api/export-materials", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          projectName: projectInfo.projectName,
          cabinets,
          panels,
          hardware,
          materialTakeoff
        })
      });
      if (!response.ok) {
        const data = await response.json();
        setIssues(data.errors ?? []);
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${projectInfo.projectName || "cad-materials"}-材料清单.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setIssues([
        {
          severity: "error",
          code: "MATERIAL_EXPORT_REQUEST_FAILED",
          message: "材料清单导出请求失败。"
        }
      ]);
    } finally {
      setIsExportingMaterials(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <h1>CAD 图 to 报价单 v2</h1>
          <p>DWG / DXF / CSV / Excel 报价单</p>
        </div>
        <div className="topbar-total">
          <span>总价</span>
          <strong>{formatCurrency(quote?.totals.total ?? 0)}</strong>
        </div>
      </header>

      <section className="workflow-grid">
        <section className="panel">
          <div className="section-title">
            <h2>项目资料</h2>
          </div>
          <div className="form-grid">
            <TextField label="项目名称" value={projectInfo.projectName} onChange={(value) => updateProject("projectName", value)} />
            <TextField label="客户名称" value={projectInfo.customerName ?? ""} onChange={(value) => updateProject("customerName", value)} />
            <TextField label="报价日期" type="date" value={projectInfo.quoteDate} onChange={(value) => updateProject("quoteDate", value)} />
            <TextField label="项目地址" value={projectInfo.address ?? ""} onChange={(value) => updateProject("address", value)} />
          </div>
          <label className="field wide">
            <span>备注</span>
            <textarea value={projectInfo.remark ?? ""} onChange={(event) => updateProject("remark", event.target.value)} rows={3} />
          </label>
        </section>

        <section className="panel">
          <div className="section-title">
            <h2>文件</h2>
          </div>
          <div className="file-grid">
            <label className="file-drop">
              <span>DWG / DXF 图纸</span>
              <input type="file" accept=".dwg,.dxf" onChange={(event) => setCadFile(event.target.files?.[0] ?? null)} />
              <strong>{cadFile?.name ?? "未选择"}</strong>
            </label>
            <label className="file-drop">
              <span>CSV 价目表（可选）</span>
              <input type="file" accept=".csv" onChange={(event) => setPriceListFile(event.target.files?.[0] ?? null)} />
              <strong>{priceListFile?.name ?? "未选择，仅分析材料"}</strong>
            </label>
          </div>
          <div className="toolbar">
            <button className="primary-button" type="button" onClick={handleParse} disabled={isParsing}>
              {isParsing ? <RefreshCw className="spin" size={18} /> : <Upload size={18} />}
              <span>{isParsing ? "解析中" : "解析文件"}</span>
            </button>
            <button className="secondary-button" type="button" onClick={handleQuote} disabled={!canQuote || isQuoting}>
              {isQuoting ? <RefreshCw className="spin" size={18} /> : <Calculator size={18} />}
              <span>{isQuoting ? "计算中" : priceListItems.length === 0 ? "缺少价目表" : "生成报价"}</span>
            </button>
            <button className="secondary-button" type="button" onClick={handleAiReview} disabled={materialTakeoff.length === 0 || isAiReviewing}>
              {isAiReviewing ? <RefreshCw className="spin" size={18} /> : <Sparkles size={18} />}
              <span>{isAiReviewing ? "复核中" : "AI复核材料"}</span>
            </button>
            <button className="secondary-button" type="button" onClick={handleMaterialExport} disabled={materialTakeoff.length === 0 || isExportingMaterials}>
              {isExportingMaterials ? <RefreshCw className="spin" size={18} /> : <FileDown size={18} />}
              <span>{isExportingMaterials ? "导出中" : "导出材料清单"}</span>
            </button>
            <button className="secondary-button" type="button" onClick={handleExport} disabled={!quote || quote.errors.length > 0 || isExporting}>
              {isExporting ? <RefreshCw className="spin" size={18} /> : <FileDown size={18} />}
              <span>{isExporting ? "导出中" : "导出 Excel"}</span>
            </button>
          </div>
        </section>

        <section className="panel status-panel">
          <div className="section-title">
            <h2>状态</h2>
          </div>
          <StatusMetrics cabinets={cabinets} panels={panels} hardware={hardware} materialTakeoff={materialTakeoff} priceListItems={priceListItems} />
          <IssueList issues={allIssues} />
        </section>
      </section>

      {quote && (
        <section className="summary-band">
          {quote.summaries.map((summary) => (
            <div className="summary-item" key={summary.category}>
              <span>{summary.label}</span>
              <strong>{formatCurrency(summary.amount)}</strong>
            </div>
          ))}
          <div className="summary-item total">
            <span>总价</span>
            <strong>{formatCurrency(quote.totals.total)}</strong>
          </div>
        </section>
      )}

      <section className="data-layout">
        <EditableCabinetTable cabinets={cabinets} onChange={updateCabinet} />
        <EditablePanelTable panels={panels} onChange={updatePanel} />
        <EditableHardwareTable hardware={hardware} onChange={updateHardware} />
        <MaterialTakeoffTable items={materialTakeoff} onChange={updateMaterialTakeoff} />
        <EditablePriceListTable items={priceListItems} onChange={updatePriceListItem} />
        <QuoteLineTable lines={quote?.lines ?? []} />
      </section>
    </main>
  );

  function updateProject(field: keyof ProjectInfo, value: string) {
    setProjectInfo((current) => ({
      ...current,
      [field]: value
    }));
  }

  function updateCabinet(index: number, field: keyof Cabinet, value: string) {
    setCabinets((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              [field]: numericCabinetFields.has(field) ? toNumber(value) : value
            }
          : item
      )
    );
    setQuote(null);
  }

  function updatePanel(index: number, field: keyof Panel, value: string) {
    setPanels((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              [field]: field === "edgeBanding"
                ? splitCsv(value)
                : numericPanelFields.has(field)
                  ? toNumber(value)
                  : value
            }
          : item
      )
    );
    setQuote(null);
  }

  function updateHardware(index: number, field: keyof HardwareItem, value: string) {
    setHardware((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              [field]: numericHardwareFields.has(field) ? toNumber(value) : value
            }
          : item
      )
    );
    setQuote(null);
  }

  function updatePriceListItem(index: number, field: keyof PriceListItem, value: string) {
    setPriceListItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              [field]: numericPriceFields.has(field) ? toNumber(value) : value
            }
          : item
      )
    );
    setQuote(null);
  }

  function updateMaterialTakeoff(index: number, field: keyof MaterialTakeoffItem, value: string) {
    setMaterialTakeoff((current) =>
      current.map((item, itemIndex) => {
        if (itemIndex !== index) return item;

        const nextValue =
          numericMaterialTakeoffFields.has(field) && value.trim() === ""
            ? undefined
            : numericMaterialTakeoffFields.has(field)
              ? toNumber(value)
              : value;

        return {
          ...item,
          [field]: nextValue
        } as MaterialTakeoffItem;
      })
    );
    setQuote(null);
  }
}

function TextField({
  label,
  value,
  type = "text",
  onChange
}: {
  label: string;
  value: string;
  type?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type={type} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function StatusMetrics({
  cabinets,
  panels,
  hardware,
  materialTakeoff,
  priceListItems
}: {
  cabinets: Cabinet[];
  panels: Panel[];
  hardware: HardwareItem[];
  materialTakeoff: MaterialTakeoffItem[];
  priceListItems: PriceListItem[];
}) {
  return (
    <div className="metric-grid">
      <Metric label="柜体" value={cabinets.length} />
      <Metric label="板件" value={panels.length} />
      <Metric label="五金" value={hardware.length} />
      <Metric label="材料项" value={materialTakeoff.length} />
      <Metric label="价格项" value={priceListItems.length} />
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function IssueList({ issues }: { issues: AppIssue[] }) {
  if (issues.length === 0) {
    return (
      <div className="issue empty">
        <CheckCircle2 size={18} />
        <span>暂无错误</span>
      </div>
    );
  }

  return (
    <div className="issue-list">
      {issues.map((issue, index) => (
        <div className={`issue ${issue.severity}`} key={`${issue.code}-${index}`}>
          <AlertTriangle size={18} />
          <span>{issue.message}</span>
        </div>
      ))}
    </div>
  );
}

function EditableCabinetTable({
  cabinets,
  onChange
}: {
  cabinets: Cabinet[];
  onChange: (index: number, field: keyof Cabinet, value: string) => void;
}) {
  return (
    <DataSection title="柜体清单">
      <table>
        <thead>
          <tr>
            <th>编号</th>
            <th>名称</th>
            <th>空间</th>
            <th>宽</th>
            <th>高</th>
            <th>深</th>
            <th>数量</th>
          </tr>
        </thead>
        <tbody>
          {cabinets.map((cabinet, index) => (
            <tr key={`${cabinet.cabinetId}-${index}`}>
              <EditableCell value={cabinet.cabinetId} onChange={(value) => onChange(index, "cabinetId", value)} />
              <EditableCell value={cabinet.name} onChange={(value) => onChange(index, "name", value)} />
              <EditableCell value={cabinet.room ?? ""} onChange={(value) => onChange(index, "room", value)} />
              <EditableCell value={cabinet.width} type="number" onChange={(value) => onChange(index, "width", value)} />
              <EditableCell value={cabinet.height} type="number" onChange={(value) => onChange(index, "height", value)} />
              <EditableCell value={cabinet.depth} type="number" onChange={(value) => onChange(index, "depth", value)} />
              <EditableCell value={cabinet.quantity} type="number" onChange={(value) => onChange(index, "quantity", value)} />
            </tr>
          ))}
        </tbody>
      </table>
    </DataSection>
  );
}

function EditablePanelTable({
  panels,
  onChange
}: {
  panels: Panel[];
  onChange: (index: number, field: keyof Panel, value: string) => void;
}) {
  return (
    <DataSection title="板件明细">
      <table>
        <thead>
          <tr>
            <th>柜体</th>
            <th>板件</th>
            <th>名称</th>
            <th>长</th>
            <th>宽</th>
            <th>厚</th>
            <th>数量</th>
            <th>材料</th>
            <th>封边</th>
            <th>封边材料</th>
          </tr>
        </thead>
        <tbody>
          {panels.map((panel, index) => (
            <tr key={`${panel.panelId}-${index}`}>
              <EditableCell value={panel.cabinetId} onChange={(value) => onChange(index, "cabinetId", value)} />
              <EditableCell value={panel.panelId} onChange={(value) => onChange(index, "panelId", value)} />
              <EditableCell value={panel.name} onChange={(value) => onChange(index, "name", value)} />
              <EditableCell value={panel.length} type="number" onChange={(value) => onChange(index, "length", value)} />
              <EditableCell value={panel.width} type="number" onChange={(value) => onChange(index, "width", value)} />
              <EditableCell value={panel.thickness} type="number" onChange={(value) => onChange(index, "thickness", value)} />
              <EditableCell value={panel.quantity} type="number" onChange={(value) => onChange(index, "quantity", value)} />
              <EditableCell value={panel.materialCode} onChange={(value) => onChange(index, "materialCode", value)} />
              <EditableCell value={panel.edgeBanding?.join(",") ?? ""} onChange={(value) => onChange(index, "edgeBanding", value)} />
              <EditableCell value={panel.edgeMaterialCode ?? ""} onChange={(value) => onChange(index, "edgeMaterialCode", value)} />
            </tr>
          ))}
        </tbody>
      </table>
    </DataSection>
  );
}

function EditableHardwareTable({
  hardware,
  onChange
}: {
  hardware: HardwareItem[];
  onChange: (index: number, field: keyof HardwareItem, value: string) => void;
}) {
  return (
    <DataSection title="五金明细">
      <table>
        <thead>
          <tr>
            <th>柜体</th>
            <th>编码</th>
            <th>名称</th>
            <th>数量</th>
          </tr>
        </thead>
        <tbody>
          {hardware.map((item, index) => (
            <tr key={`${item.hardwareCode}-${index}`}>
              <EditableCell value={item.cabinetId} onChange={(value) => onChange(index, "cabinetId", value)} />
              <EditableCell value={item.hardwareCode} onChange={(value) => onChange(index, "hardwareCode", value)} />
              <EditableCell value={item.name} onChange={(value) => onChange(index, "name", value)} />
              <EditableCell value={item.quantity} type="number" onChange={(value) => onChange(index, "quantity", value)} />
            </tr>
          ))}
        </tbody>
      </table>
    </DataSection>
  );
}

function EditablePriceListTable({
  items,
  onChange
}: {
  items: PriceListItem[];
  onChange: (index: number, field: keyof PriceListItem, value: string) => void;
}) {
  return (
    <DataSection title="价目表">
      <table>
        <thead>
          <tr>
            <th>编码</th>
            <th>名称</th>
            <th>类别</th>
            <th>规格</th>
            <th>单位</th>
            <th>单价</th>
            <th>计价方式</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={`${item.itemCode}-${index}`}>
              <EditableCell value={item.itemCode} onChange={(value) => onChange(index, "itemCode", value)} />
              <EditableCell value={item.itemName} onChange={(value) => onChange(index, "itemName", value)} />
              <EditableCell value={item.category} onChange={(value) => onChange(index, "category", value)} />
              <EditableCell value={item.spec} onChange={(value) => onChange(index, "spec", value)} />
              <EditableCell value={item.unit} onChange={(value) => onChange(index, "unit", value)} />
              <EditableCell value={item.unitPrice} type="number" onChange={(value) => onChange(index, "unitPrice", value)} />
              <EditableCell value={item.pricingMethod} onChange={(value) => onChange(index, "pricingMethod", value)} />
            </tr>
          ))}
        </tbody>
      </table>
    </DataSection>
  );
}

function MaterialTakeoffTable({
  items,
  onChange
}: {
  items: MaterialTakeoffItem[];
  onChange: (index: number, field: keyof MaterialTakeoffItem, value: string) => void;
}) {
  return (
    <DataSection title="材料清单">
      <table>
        <thead>
          <tr>
            <th>类型</th>
            <th>名称</th>
            <th>材料线索</th>
            <th>材料状态</th>
            <th>规格</th>
            <th>长(mm)</th>
            <th>宽(mm)</th>
            <th>高(mm)</th>
            <th>厚度</th>
            <th>材料编码</th>
            <th>柜体</th>
            <th>数量</th>
            <th>单位</th>
            <th>来源图层</th>
            <th>来源文本</th>
            <th>尺寸来源</th>
            <th>规格来源</th>
            <th>置信度</th>
            <th>备注</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={item.id}>
              <SelectCell value={item.kind} options={materialKindOptions} onChange={(value) => onChange(index, "kind", value)} />
              <EditableCell value={item.name} onChange={(value) => onChange(index, "name", value)} />
              <EditableCell value={item.materialHint ?? ""} onChange={(value) => onChange(index, "materialHint", value)} />
              <SelectCell value={item.materialStatus} options={materialStatusOptions} onChange={(value) => onChange(index, "materialStatus", value)} />
              <EditableCell value={item.spec ?? ""} onChange={(value) => onChange(index, "spec", value)} />
              <EditableCell value={item.lengthMm ?? ""} type="number" onChange={(value) => onChange(index, "lengthMm", value)} />
              <EditableCell value={item.widthMm ?? ""} type="number" onChange={(value) => onChange(index, "widthMm", value)} />
              <EditableCell value={item.heightMm ?? ""} type="number" onChange={(value) => onChange(index, "heightMm", value)} />
              <EditableCell value={item.thicknessMm ?? ""} type="number" onChange={(value) => onChange(index, "thicknessMm", value)} />
              <EditableCell value={item.materialCode ?? ""} onChange={(value) => onChange(index, "materialCode", value)} />
              <EditableCell value={item.cabinetId ?? ""} onChange={(value) => onChange(index, "cabinetId", value)} />
              <EditableCell value={item.quantity} type="number" onChange={(value) => onChange(index, "quantity", value)} />
              <SelectCell value={item.unit} options={materialUnitOptions} onChange={(value) => onChange(index, "unit", value)} />
              <EditableCell value={item.sourceLayer ?? ""} onChange={(value) => onChange(index, "sourceLayer", value)} />
              <EditableCell value={item.sourceText ?? ""} onChange={(value) => onChange(index, "sourceText", value)} />
              <EditableCell value={item.dimensionSourceText ?? ""} onChange={(value) => onChange(index, "dimensionSourceText", value)} />
              <EditableCell value={item.specSourceText ?? ""} onChange={(value) => onChange(index, "specSourceText", value)} />
              <SelectCell value={item.confidence} options={confidenceOptions} onChange={(value) => onChange(index, "confidence", value)} />
              <EditableCell value={item.note ?? ""} onChange={(value) => onChange(index, "note", value)} />
            </tr>
          ))}
        </tbody>
      </table>
    </DataSection>
  );
}

function QuoteLineTable({ lines }: { lines: QuoteLine[] }) {
  return (
    <DataSection title="报价明细">
      <table>
        <thead>
          <tr>
            <th>分类</th>
            <th>项目</th>
            <th>数量</th>
            <th>单位</th>
            <th>单价</th>
            <th>金额</th>
            <th>公式</th>
            <th>依据</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id}>
              <td>{quoteCategoryLabels[line.category]}</td>
              <td>{line.itemName}</td>
              <td>{line.quantity}</td>
              <td>{line.unit}</td>
              <td>{line.unitPrice}</td>
              <td>{formatCurrency(line.amount)}</td>
              <td className="formula">{line.formula}</td>
              <td>{line.evidence}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </DataSection>
  );
}

function DataSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="data-section">
      <div className="section-title">
        <h2>{title}</h2>
      </div>
      <div className="table-wrap">{children}</div>
    </section>
  );
}

function EditableCell({
  value,
  type = "text",
  onChange
}: {
  value: string | number;
  type?: string;
  onChange: (value: string) => void;
}) {
  return (
    <td>
      <input type={type} value={value} onChange={(event) => onChange(event.target.value)} />
    </td>
  );
}

function SelectCell({
  value,
  options,
  onChange
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <td>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </td>
  );
}

function todayString(): string {
  return new Date().toISOString().slice(0, 10);
}

function toNumber(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function splitCsv(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function mergeAiNote(currentNote: string | undefined, aiNote: string | undefined): string | undefined {
  const normalizedAiNote = aiNote?.trim();
  if (!normalizedAiNote) return currentNote;

  const aiText = normalizedAiNote.startsWith("AI复核") ? normalizedAiNote : `AI复核：${normalizedAiNote}`;
  if (currentNote?.includes(normalizedAiNote) || currentNote?.includes(aiText)) {
    return currentNote;
  }

  return [currentNote, aiText].filter(Boolean).join("；");
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2
  }).format(value);
}
