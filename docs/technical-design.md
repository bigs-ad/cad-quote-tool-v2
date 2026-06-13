# 技术方案

状态：已实现，按本文技术方案支持 DWG/DXF、可选价目表、材料明细和 Excel 导出。

## 1. 推荐技术栈

MVP 推荐使用单仓库 Web 应用：

1. 框架：Next.js + React + TypeScript。
2. UI：React 组件和 CSS Modules 或 Tailwind CSS。
3. 服务端：Next.js API Routes / Route Handlers。
4. CAD 解析：封装独立 DWG 转换模块和 DXF 解析模块。
5. CSV 解析：封装独立价目表解析模块。
6. Excel 导出：封装独立导出模块。
7. 校验：使用 schema 校验库。
8. 测试：Vitest。

选择理由：

1. 单仓库便于快速开发和本地运行。
2. 前后端边界清晰，解析和报价逻辑可以独立成模块。
3. TypeScript 有利于维护复杂报价数据模型。
4. 后续可拆分为独立后端服务，不影响核心领域模型。

## 2. 推荐目录结构

```text
docs/
config/
samples/
src/
  app/
    page.tsx
    api/
      parse/
      quote/
      export/
      export-materials/
      ai/
        material-review/
  components/
  lib/
    ai/
      deepseekMaterialReview.ts
    cad/
      convertDwg.ts
      parseDxf.ts
      cadTypes.ts
    price-list/
      parsePriceList.ts
      priceListTypes.ts
    pricing/
      calculateQuote.ts
      pricingTypes.ts
    export/
      exportExcel.ts
    validation/
tests/
  cad/
  price-list/
  pricing/
  export/
```

## 3. 架构分层

```text
UI 层
  上传文件、展示解析结果、人工修正、展示报价、触发导出

API 层
  文件接收、调用解析模块、调用报价模块、返回结构化结果

解析层
  CAD 解析、价目表解析、输入校验

领域层
  柜体、板件、材料、报价规则、报价明细、汇总

导出层
  Excel 报价单生成、材料清单 Excel 生成

AI 辅助层
  基于已解析材料清单做证据型复核，不直接替代 CAD 解析或报价计算
```

关键约束：

1. UI 不直接实现 CAD 解析。
2. UI 不直接实现报价公式。
3. 报价规则从配置加载。
4. 导出逻辑独立封装，避免与页面展示耦合。

## 4. 数据模型

### 4.1 项目信息

```ts
export interface ProjectInfo {
  projectName: string;
  customerName?: string;
  quoteDate: string;
  address?: string;
  remark?: string;
}
```

### 4.2 柜体

```ts
export interface Cabinet {
  cabinetId: string;
  name: string;
  room?: string;
  width: number;
  height: number;
  depth: number;
  quantity: number;
  materialCode?: string;
  note?: string;
}
```

### 4.3 板件

```ts
export interface Panel {
  cabinetId: string;
  panelId: string;
  name: string;
  length: number;
  width: number;
  thickness: number;
  quantity: number;
  materialCode: string;
  edgeBanding?: string[];
  edgeMaterialCode?: string;
  processCode?: string;
}
```

### 4.4 材料提取项

```ts
export interface MaterialTakeoffItem {
  id: string;
  kind: "panel" | "hardware" | "accessory" | "note";
  name: string;
  materialCode?: string;
  cabinetId?: string;
  quantity: number;
  unit: "pcs" | "m" | "m2" | "item";
  spec?: string;
  lengthMm?: number;
  widthMm?: number;
  heightMm?: number;
  thicknessMm?: number;
  materialStatus: "matched" | "unconfirmed" | "not_required";
  sourceLayer?: string;
  sourceText?: string;
  dimensionSourceText?: string;
  specSourceText?: string;
  confidence: "high" | "medium" | "low";
  note?: string;
}
```

### 4.5 价目表项

```ts
export interface PriceListItem {
  itemCode: string;
  itemName: string;
  category: "board" | "edge" | "hardware" | "processing" | "installation" | "service";
  spec: string;
  unit: "m2" | "m" | "pcs" | "set" | "item" | "%";
  unitPrice: number;
  pricingMethod: "area" | "length" | "quantity" | "fixed" | "percentage";
  enabled?: boolean;
  note?: string;
}
```

### 4.6 报价明细

```ts
export interface QuoteLine {
  id: string;
  category: "board" | "edge" | "hardware" | "processing" | "installation" | "management" | "tax";
  sourceId?: string;
  itemCode?: string;
  itemName: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  amount: number;
  formula: string;
  evidence: string;
}
```

## 5. 处理流程

1. 用户上传 DWG/DXF，并可选上传 CSV。
2. API 校验文件扩展名和大小。
3. 如果上传 DWG，API 调用转换器生成临时 DXF。
4. CAD 解析模块输出柜体、板件、五金、材料清单、长宽高/厚度、规格、材料确认状态、警告和错误。
5. 如果上传 CSV，价目表解析模块输出标准化价格项；如果未上传 CSV，则返回空价目表和材料清单模式警告。
6. UI 展示解析结果。
7. 用户可选调用 AI 复核材料清单；AI 只基于来源文本、图层、规格来源和现有字段生成建议。
8. 用户在网页表格中修正解析结果。
9. 报价模块接收修正后的结构化数据、价目表和规则配置。
10. 报价模块生成明细、汇总、公式依据和错误警告。
11. UI 展示报价结果。
12. 导出模块生成报价 Excel 或材料清单 Excel 文件。

## 6. API 设计

MVP 已实现以下接口：

| 接口 | 方法 | 说明 |
| --- | --- | --- |
| `/api/parse` | POST | 上传 DWG/DXF 和可选 CSV，返回 CAD、价目表、材料提取清单、错误和警告。 |
| `/api/quote` | POST | 使用修正后的结构化数据生成报价。 |
| `/api/export` | POST | 根据报价数据生成 Excel。 |
| `/api/export-materials` | POST | 未生成报价时，根据柜体、板件、五金和材料清单生成 Excel。 |
| `/api/ai/material-review` | POST | 调用 DeepSeek 对材料清单做证据型复核，返回可合并到表格的建议。 |

## 7. CAD 解析设计

解析器职责：

1. 读取 DXF 文本。
2. 提取实体、图层、块插入和文本。
3. 按 `docs/cad-spec.md` 映射为领域模型。
4. 校验必需字段。
5. 生成错误和警告。

优先级：

1. `CABINET`、`PANEL`、`HARDWARE` 块属性。
2. `CAB|...`、`PANEL|...`、`HW|...` 结构化文本。
3. 普通文本和尺寸标注候选。

## 7.1 DWG/DXF 解析架构扩展

本阶段目标不是泛化支持所有 DWG，而是支持实际素材中主要图纸结构。当前实现采用“转换优先、DXF 解析复用”的架构，不直接读取 DWG 二进制。

推荐流程：

```text
上传 DWG 或 DXF
  -> 文件类型校验
  -> 如果是 DWG：调用转换模块生成临时 DXF
  -> 如果是 DXF：直接进入 DXF 解析
  -> 提取 DXF 实体、图层、块、文字、标注
  -> 映射为 Cabinet / Panel / Hardware
  -> 返回解析结果、警告和错误
  -> 网页人工校正
  -> 如有价目表：报价计算
  -> 如无价目表：材料清单导出
```

### 转换模块

已新增模块：

```text
src/lib/cad/convertDwg.ts
```

职责：

1. 检查服务端是否配置了可执行转换器。
2. 将上传的 DWG 写入项目临时目录或系统临时目录。
3. 调用转换命令生成 DXF。
4. 返回 DXF 路径或明确错误。
5. 清理临时文件。

配置：

```text
DWG_CONVERTER_PATH=/path/to/dwg2dwg
```

未配置时，当前本地开发环境会尝试使用：

```text
work/tools/qcad-mount/QCAD.app/Contents/Resources/dwg2dwg
```

如果转换器不存在，返回错误：

```text
DWG_CONVERTER_NOT_CONFIGURED
```

### 解析模块

现有 `src/lib/cad/parseDxf.ts` 承担 DXF 解析职责，并包含两条路径：

1. 结构化路径：标准块属性和 `CAB|`、`PANEL|`、`HW|` 文本。
2. 启发式路径：在没有结构化数据时，从普通文本、块名和图层中识别柜体、板件、五金、配件和材料清单。

具体能力：

1. 读取普通 DXF 实体中的 `TEXT` / `MTEXT`。
2. 读取 `INSERT` 块名和 `ATTRIB` 属性。
3. 读取 `DIMENSION` 尺寸标注。
4. 生成 `MaterialTakeoffItem[]`，用于无价目表材料清单模式。
5. 从明确文字中提取长宽高/厚度和规格，例如 `800x600x18mm`、`长800宽600高2400`、`18厚`、`板厚18`。
6. 从 `DIMENSION` 的标注点距离计算候选尺寸，按邻近关系写入可匹配材料明细；这些值只作为候选，不作为无需复核的生产拆单尺寸。

### 错误处理

新增或复用错误码：

| 错误码 | 场景 |
| --- | --- |
| `DWG_CONVERTER_NOT_CONFIGURED` | 用户上传 DWG，但服务端没有配置转换器。 |
| `DWG_CONVERSION_FAILED` | 转换器执行失败。 |
| `DWG_CONVERSION_OUTPUT_MISSING` | 转换完成但没有生成 DXF。 |
| `DXF_ENTITY_RULE_NOT_CONFIRMED` | DXF 能读取实体，但尚未确认可映射的图纸规则。 |
| `CAD_NO_QUOTE_DATA` | 图纸中没有足够数据进入报价。 |
| `PRICE_LIST_NOT_PROVIDED` | 未上传价目表，仅输出材料明细。 |
| `DXF_PANEL_DIMENSIONS_INCOMPLETE` | 识别到板件/材料，但缺少可报价尺寸。 |
| `QUOTE_PANEL_DIMENSION_INCOMPLETE` | 报价时发现板件长宽厚或数量不完整。 |
| `MATERIAL_STATUS_UNCONFIRMED` | 图纸中可识别条目，但材料编码或材料说明需要人工确认。 |

### 降级路径

如果服务端没有 DWG 转换工具，应允许用户：

1. 手动将 DWG 导出为 DXF。
2. 在网页上传转换后的 DXF。
3. 使用现有 DXF 解析、人工校正和报价流程。

### 当前实现前置条件

1. 直接上传 DWG 需要服务端存在可执行转换器。
2. 启发式解析只产生可修正报价输入，不保证无需人工复核即可报价。
3. 未上传价目表时，系统不调用报价计算，但允许导出材料清单。

## 8. AI 材料复核设计

AI 复核模块位于 `src/lib/ai/deepseekMaterialReview.ts`，通过环境变量配置：

```text
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash
```

职责：

1. 接收 `MaterialTakeoffItem[]`，不接收原始 DWG 二进制。
2. 将材料名称、来源文本、图层、规格来源、现有材料线索和确认状态整理为受控 JSON。
3. 调用 DeepSeek OpenAI-compatible chat completions 接口。
4. 要求模型返回严格 JSON，仅包含 `id`、`materialHint`、`spec`、`lengthMm`、`widthMm`、`heightMm`、`thicknessMm`、`materialStatus`、`confidence`、`note`。
5. 服务端校验 AI 返回结构，只合并当前材料清单中存在的 `id`。
6. UI 将 AI 建议合并回可编辑表格，最终仍以人工确认后的字段为准。

限制：

1. AI 不生成报价金额。
2. AI 不自动补材料编码；没有明确证据时保持 `materialStatus = "unconfirmed"`。
3. AI 不替代 DWG 转换、DXF 解析和报价规则计算。
4. 未配置 `DEEPSEEK_API_KEY` 时返回 `AI_API_KEY_MISSING`，基础功能不受影响。

## 9. 价目表解析设计

解析器职责：

1. 读取 CSV。
2. 校验必要表头。
3. 标准化类别、单位和计价方式。
4. 将价格转为数字。
5. 过滤未启用项。
6. 对重复 `itemCode` 报错。

## 10. 报价计算设计

报价计算模块输入：

1. 项目信息。
2. 柜体、板件、五金。
3. 价目表项。
4. 报价规则配置。

输出：

1. 报价明细。
2. 分类汇总。
3. 总价。
4. 公式依据。
5. 错误和警告。

计算模块应保持纯函数风格，便于自动化测试。

如果板件长、宽、厚或数量不完整，报价模块返回 `QUOTE_PANEL_DIMENSION_INCOMPLETE`，不会生成 0 元板材报价。启发式解析得到的板件通常需要先人工补全尺寸和材料编码，再生成报价。

## 11. Excel 导出设计

Excel 导出模块支持两类输出：

1. 报价 Excel：输入报价结果，输出完整报价单 `.xlsx`。
2. 材料清单 Excel：不要求报价结果，输入柜体、板件、五金和 `MaterialTakeoffItem[]`，输出材料清单 `.xlsx`。

报价 Excel 工作表：

1. `项目汇总`
2. `柜体清单`
3. `板材明细`
4. `封边明细`
5. `五金明细`
6. `材料提取清单`
7. `费用汇总`
8. `计算依据`

材料清单 Excel 工作表：

1. `材料清单汇总`
2. `柜体清单`
3. `板件清单`
4. `五金清单`
5. `材料提取清单`

导出模块不重新计算价格；报价 Excel 只使用报价模块的结果，材料清单 Excel 只输出可追溯清单和人工修正后的字段。

## 12. 扩展方向

后续可扩展：

1. Excel 价目表导入。
2. PDF 报价单导出。
3. 多厂家报价规则模板。
4. 多项目保存和历史版本。
5. 客户报价单模板。
6. 用户、角色和权限。
7. DWG 转 DXF 服务或商业解析 SDK。
8. 更复杂的 CAD 几何识别。

## 13. 风险和限制

1. CAD 图纸标准化程度直接决定解析准确率。
2. DWG 解析依赖转换链；当前本机已验证 QCAD trial，但生产环境仍需正式授权或替代转换器。
3. 几何智能识别不适合第一版作为核心依赖。
4. 报价规则需要持续和实际业务口径校准。
5. Excel 导出格式需要人工验收，不能只靠单元测试。
6. 启发式解析和 AI 复核结果必须人工复核，尤其是长宽高/厚度、数量、材料、规格和所属柜体。

## 14. 实现状态

1. Next.js + TypeScript 应用已实现。
2. CAD 解析、价目表解析、报价计算和 Excel 导出已拆分为独立模块。
3. 页面支持上传、人工修正、AI 复核材料、生成报价、查看明细、导出材料清单 Excel 和导出报价 Excel。
4. 样例文件位于 `samples/`。
5. 自动化测试覆盖 CAD 解析、真实 DWG 转换、CSV 解析、报价计算和 Excel 导出。

## 15. 已确认决策

1. 使用 Next.js + TypeScript 作为 MVP 技术栈。
2. UI 样式使用轻量自定义样式，不引入重型组件库。
3. MVP 不持久化项目数据，只在单次会话中处理。
4. 文件大小上限先设为 50MB。
