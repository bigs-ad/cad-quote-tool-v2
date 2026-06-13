# DWG 素材分析报告

状态：已完成分析，并已实现“DWG -> DXF -> 材料清单/报价输入”的 MVP 链路。

## 1. 分析范围

实际 CAD 素材目录：

```text
/Users/jiangminjie/Documents/巨奥/CAD图
```

约束：

1. 未移动、删除或覆盖原始 DWG 文件。
2. 中间分析产物放在项目内 `work/dwg-analysis/`。
3. `work/` 已加入 `.gitignore`，不作为项目源码提交。

## 2. 素材盘点

当前目录共有 2 个 DWG 文件。

| 文件名 | 大小 | 文件类型 | DWG 头 |
| --- | ---: | --- | --- |
| `杭州锦尚C区28幢莎莎老师.dwg` | 532317 bytes | AutoCAD 2013-2017 | `AC1027` |
| `云之湾20260610-地下室柜(1).dwg` | 1457408 bytes | AutoCAD 2007/2008/2009 | `AC1021` |

目录中未发现 DXF、PDF、Excel、CSV 或配套图纸规范文件。

## 3. 工具安装与转换链路

本机未发现 Homebrew、ODA File Converter、LibreDWG、LibreCAD、AutoCAD CLI 等工具。为满足直接上传 DWG 的要求，已安装并验证 QCAD Professional Trial arm64。

当前工具位置：

```text
work/tools/qcad-trial-arm64.dmg
work/tools/qcad-mount/QCAD.app/Contents/Resources/dwg2dwg
work/tools/qcad-mount/QCAD.app/Contents/Resources/dwginfo
work/tools/qcad-mount/QCAD.app/Contents/Resources/dwg2csv
work/tools/qcad-mount/QCAD.app/Contents/Resources/dwg2svg
```

转换命令：

```bash
dwg2dwg -f -r R27 -o output.dxf input.dwg
```

已生成的中间 DXF：

```text
work/dwg-analysis/converted/杭州锦尚C区28幢莎莎老师.dxf
work/dwg-analysis/converted/云之湾20260610-地下室柜(1).dxf
```

限制：

1. QCAD trial 每次脚本运行有约 15 秒延迟。
2. 生产环境应使用正式授权 QCAD、ODA File Converter 或其他合规转换器。
3. 服务端通过 `DWG_CONVERTER_PATH` 配置转换器路径；未配置时尝试使用当前项目内 QCAD 挂载路径。
4. 如果转换器不存在，上传 DWG 会返回 `DWG_CONVERTER_NOT_CONFIGURED`。

## 4. 真实 DWG 结构发现

### 4.1 `杭州锦尚C区28幢莎莎老师.dwg`

`dwginfo` 可读取图层：

```text
Defpoints
活动家具
地面填充
.
平面-家具内线
门板
0
五金
文字
250
----墙体
平面-家具外线
柜体
```

可见块名包括：

```text
_DOT
*PAPER_SPACE
*MODEL_SPACE
_Oblique
MK-DJ-0528
A$C79C80F43
A$C01EB0BB3
A$C074D4DC8
_ArchTick
```

转换后的 DXF 扫描结果：

1. 实体数约 2680。
2. 文本数 143。
3. 尺寸标注 473。
4. 块插入 30。
5. 关键文本包括 `活动层板`、`杭州锦尚C区28幢1402酒柜施工图`、`1402次卧衣柜施工图`、`1402主卧施工图`、`1402阳台施工图`。
6. `五金` 图层中存在匿名块 `A$C79C80F43`，当前只能作为“未命名五金块”候选。

### 4.2 `云之湾20260610-地下室柜(1).dwg`

`dwginfo` 可读取图层，代表性图层包括：

```text
YQ_TEXT
YQ_DIM
YQ_IDEN
YQ_SYMB
图框
标注区域
家具
家私
2D
0
```

可见块名中包含实际业务对象：

```text
吊轨
短衣服
长衣服
均分隔板
烟斗铰(带制 内笼门)
电源插座
【Ajiang】五金配件-海蒂诗三节轨
模块3
```

转换后的 DXF 扫描结果：

1. 实体数约 8144。
2. 文本数 226。
3. 尺寸标注 656。
4. 块插入 96。
5. 关键柜体文本包括 `地下室储物柜-1/-2/-3`、`地下室茶水柜`、`鞋柜`、`玄关柜`、`水吧台`、`地下室书柜高2715`。
6. 关键材料/板件文本包括 `岩板台面`、`岩板背板`、`岩板面板`、`玻璃挡板`、`假门`、`折叠门`。
7. 关键五金/配件文本包括 `LED灯带`、`轨道插座`、`配电箱`、`电箱`、`风口`、`全身镜`。

## 5. 尺寸标注结论

两个转换后的 DXF 均包含大量 `DIMENSION` 实体，但实际 group `42` 多为 `-1.0`。当前解析器会从 group `13/23` 和 `14/24` 计算标注点距离，再按邻近关系把可用标注作为材料长宽厚候选。

当前处理策略：

1. 读取尺寸标注数量和可计算候选数量。
2. 输出 `DXF_DIMENSIONS_REFERENCE_ONLY` 警告。
3. 将匹配到的水平标注作为长、垂直标注作为宽，小尺寸标注作为厚度候选写入材料明细。
4. 候选长宽厚需要人工确认；若仍缺少尺寸或材料编码，需要人工补全后才能生成可靠报价。

## 6. 当前实现

已新增：

1. `src/lib/cad/convertDwg.ts`：调用转换器将 DWG 转为临时 DXF。
2. `src/lib/cad/parseDxf.ts`：保留结构化 DXF 精确解析，并新增真实施工图启发式解析。
3. `/api/parse`：支持 `.dwg`、`.dxf`，价目表可选。
4. 前端：支持上传 DWG/DXF；未上传 CSV 时展示、修正并导出材料清单，禁止生成金额报价。
5. Excel 导出：报价导出时可包含 `材料提取清单` 工作表；未生成报价时可单独导出材料清单 Excel。

启发式解析会输出：

1. `cabinets`：柜体候选。
2. `panels`：板件/材料候选，尺寸缺失处为 0。
3. `hardware`：五金/配件候选。
4. `materialTakeoff`：板件、五金、配件、材料汇总，包含材料线索、长宽高/厚度、规格、材料确认状态和来源文本。
5. `warnings`：启发式解析、尺寸缺失、尺寸仅参考等警告。

## 7. 当前限制

1. 不直接解析 DWG 二进制。
2. 不承诺支持任意 DWG 和任意出图规范。
3. 不从几何线条自动拆算板件。
4. 尺寸标注只作为邻近候选，不保证等于最终生产拆件尺寸。
5. 启发式数量按文字或块出现次数统计，可能需要人工合并。
6. 启发式所属柜体按最近柜体文字估算，需要人工复核。
7. 没有价目表时不生成报价金额。
8. 材料未在图纸中明确标注时，系统只输出“材料待确认”，不自动猜测具体品牌、花色或价目表编码。

## 8. 验证结果

执行日期：2026-06-13。

自动化测试已覆盖：

1. 结构化 DXF 解析。
2. 真实 DWG 转换后的 DXF 启发式解析。
3. 本机 QCAD 转换真实 DWG。
4. 板件尺寸不完整时阻止生成 0 元板材报价。
5. Excel 报价导出包含材料提取清单。
6. 未生成报价时也可以导出材料清单 Excel。
7. 明确文字中的长宽高、规格/板厚可写入材料清单。

验证命令：

```bash
npm run typecheck
npm test
```

当前结果：

1. TypeScript 类型检查通过。
2. Vitest 通过：7 个测试文件，14 个测试用例。
3. DWG 转换测试在当前本机环境实际调用 QCAD，耗时约 17 秒。

## 9. 后续建议

1. 为生产环境确定正式 DWG 转换器授权和安装路径。
2. 收集更多 DWG 样本，沉淀不同厂家或设计师的解析 profile。
3. 如果有人工拆单表或历史报价单，用它们反向校验启发式提取准确率。
4. 增加材料名称到价目表编码的映射配置，减少人工改编码。
5. 后续再评估从尺寸标注和图形几何推断板件尺寸，但不应在当前 MVP 中承诺。
