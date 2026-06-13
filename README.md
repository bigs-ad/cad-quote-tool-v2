# CAD 图 to 报价单 v2

状态：MVP 已实现并通过本地验证，当前以 DWG/DXF 材料清单识别为主流程，并支持可选 CSV 价目表和 Excel 报价导出。

本项目目标是开发一个 Web 工具，用于根据全屋定制柜体 CAD 图纸生成结构化、可导出的材料清单；上传材料价目表后，可进一步生成详细报价单。

## MVP 范围

当前 MVP：

1. CAD 输入：DWG 和 DXF。
2. 价目表输入：CSV，可选。
3. CAD 解析：结构化 DXF 按约定图层、块属性和结构化文本解析；实际 DWG 通过转换器转 DXF 后启发式提取柜体、板件、五金、配件、长宽高/厚度、规格和材料确认状态。
4. 报价规则：使用配置文件。
5. 网页功能：上传、解析、人工修正、报价明细查看。
6. 导出：材料清单 Excel 和报价 Excel。

PDF、任意非标准 CAD 几何智能识别、多项目管理、权限管理和客户模板管理暂不进入 MVP。

## 文档

1. `docs/requirements.md`：需求说明。
2. `docs/cad-spec.md`：CAD 图纸规范。
3. `docs/pricing-rules.md`：报价规则说明。
4. `docs/technical-design.md`：技术方案。
5. `docs/test-plan.md`：测试计划。
6. `docs/decision-checklist.md`：开发前决策清单。

## 已实现功能

1. 上传 DWG/DXF 图纸和可选 CSV 价目表。
2. 解析结构化 DXF 文本标注中的柜体、板件和五金。
3. 解析 CSV 价目表中的材料名称、规格、单位、单价和计价方式。
4. 在网页表格中人工修正柜体、板件、五金和价目表数据。
5. 根据 `config/pricing-rules.json` 生成报价明细和汇总。
6. 展示板材、损耗、封边、五金、加工费、安装费、税费和管理费。
7. 展示每条报价明细的计算公式和计价依据。
8. 导出 Excel 报价单。
9. 未上传价目表时展示并允许导出柜体、板件、五金和材料清单，不生成金额报价。
10. 对格式不支持、字段缺失、材料缺失、DWG 转换器缺失等问题输出错误提示。

## 推荐技术栈

已确认技术栈：

1. Next.js + React + TypeScript。
2. 独立 CAD 解析模块。
3. 独立价目表解析模块。
4. 独立报价计算模块。
5. 独立 Excel 导出模块。
6. Vitest 自动化测试。

## 计划目录结构

```text
docs/
config/
samples/
src/
  app/
  components/
  lib/
    cad/
    price-list/
    pricing/
    export/
    validation/
tests/
```

## 本地运行

本地运行：

```bash
npm install
npm run dev
```

本地访问地址：

```text
http://localhost:3000
```

## DWG 转换器

DWG 不是在 Node.js 中直接解析二进制，而是先调用服务端转换器生成临时 DXF。

优先配置：

```bash
export DWG_CONVERTER_PATH=/path/to/dwg2dwg
```

当前本机开发环境已验证 QCAD trial 挂载路径：

```text
work/tools/qcad-mount/QCAD.app/Contents/Resources/dwg2dwg
```

如果转换器不存在，上传 DWG 会返回 `DWG_CONVERTER_NOT_CONFIGURED`。QCAD trial 脚本运行有约 15 秒延迟，生产环境应使用正式授权或替代转换器。

## AI 配置

当前项目已提供可选的 DeepSeek 材料清单复核接口和页面按钮。API key 不应写入源码、文档或测试文件；本地请放在 `.env.local` 或运行环境变量中。

可用配置项见 `.env.example`。未配置 `DEEPSEEK_API_KEY` 时，基础 CAD 解析、材料清单导出和报价功能仍可使用；点击“AI复核材料”会提示缺少配置。

```bash
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash
```

## 测试

测试：

```bash
npm run typecheck
npm test
npm run build
```

安全审计：

```bash
npm audit --audit-level=moderate
```

当前依赖使用 `overrides` 将 `postcss` 和 `uuid` 的传递依赖提升到无已知中等风险版本。

## 使用流程

目标使用流程：

1. 打开 Web 应用。
2. 填写项目基本信息。
3. 上传 DWG 或 DXF 图纸。
4. 可选上传 CSV 材料价目表。
5. 查看 CAD 和价目表解析结果。
6. 可选点击“AI复核材料”，让 DeepSeek 基于来源文本补充材料线索、长宽高/厚度、规格和待确认备注。
7. 人工修正解析结果。
8. 如果已上传价目表，生成报价。
9. 如果未上传价目表，只查看、修正和导出材料清单。
10. 查看报价明细和汇总。
11. 导出 Excel 报价单。

## 样例文件

项目提供样例：

```text
samples/sample-cabinet.dxf
samples/sample-price-list.csv
samples/invalid-price-list-missing-column.csv
```

样例接口验证结果：

```text
解析状态：200
报价状态：200
导出状态：200
样例总价：931.31
```

## 已确认事项

1. MVP 支持 DXF，以及通过转换器转 DXF 的 DWG。
2. CAD 识别采用约定式图层、块属性、文本标注和真实施工图启发式文本/块名识别，可提取明确文字和邻近尺寸标注候选中的长宽高、规格/板厚。
3. 价目表导入先只支持 CSV，且允许不上传。
4. 报价默认参数为损耗 5%、安装费 8%、税费 0%、管理费 0%。
5. 人工修正以网页表格编辑为主。

## 当前限制

1. 不直接解析 DWG 二进制，必须依赖转换器。
2. 不支持任意非标准 CAD 图纸。
3. 不从几何线条智能推断柜体结构或完整板件尺寸。
4. CSV 价目表导入已实现，Excel 价目表导入未进入 MVP。
5. PDF 报价单导出未进入 MVP。
6. 项目历史、多用户权限、客户模板和多厂家规则模板未进入 MVP。
7. 启发式解析和 AI 复核结果必须人工复核；材料未标注时显示“材料待确认”，板件长宽厚不完整时不会生成金额报价。
