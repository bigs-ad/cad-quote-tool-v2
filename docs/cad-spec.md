# CAD 图纸规范

状态：已实现，作为当前 DWG/DXF 输入规范和解析边界。

## 1. 支持格式

当前 MVP 支持两类 CAD 输入：

1. 结构化 DXF：按约定图层、块属性和文本标注精确解析。
2. DWG：先由服务端转换器转为临时 DXF，再复用 DXF 解析器；如果图纸不符合结构化约定，则进入实际施工图启发式材料清单解析。

| 格式 | MVP 支持 | 说明 |
| --- | --- | --- |
| DXF | 是 | 优先支持文本型 DXF，按约定图层、块属性和文本标注解析。 |
| DWG | 是，依赖转换器 | 不直接解析 DWG 二进制。当前通过 QCAD `dwg2dwg` 或 `DWG_CONVERTER_PATH` 指向的转换器转为 DXF 后解析。 |
| PDF | 否 | PDF 图纸缺少稳定结构化信息，不适合作为 MVP 自动报价输入。 |
| 图片 | 否 | 图片需要 OCR 和图形识别，误差较大。 |

## 1.1 实际 DWG 素材分析

素材目录：

```text
/Users/jiangminjie/Documents/巨奥/CAD图
```

文件：

| 文件名 | 大小 | DWG 版本 |
| --- | ---: | --- |
| `杭州锦尚C区28幢莎莎老师.dwg` | 532317 bytes | AutoCAD 2013-2017，`AC1027` |
| `云之湾20260610-地下室柜(1).dwg` | 1457408 bytes | AutoCAD 2007/2008/2009，`AC1021` |

已验证转换链路：

1. 已下载并挂载 QCAD Professional Trial arm64。
2. 已使用 `dwg2dwg -f -r R27 -o output.dxf input.dwg` 将上述两个 DWG 转为 AutoCAD 2013 DXF。
3. 已在自动化测试中调用本机转换器，把 `杭州锦尚C区28幢莎莎老师.dwg` 转为 DXF 并验证输出存在。
4. QCAD trial 每次脚本运行存在约 15 秒延迟；生产部署应使用正式授权或替换为 ODA/其他合规转换器。

当前 DWG 支持边界：

1. 不承诺支持所有 DWG 版本和所有 CAD 复杂实体。
2. 服务端没有转换器时，上传 DWG 会返回 `DWG_CONVERTER_NOT_CONFIGURED`。
3. DWG 转换后的 DXF 如缺少结构化柜体/板件尺寸，只能输出可修正材料清单，不能直接生成可靠金额报价。
4. 当前真实图纸的尺寸标注可读取为长宽厚候选，并可写入材料明细；候选值仍需人工确认，不能等同于生产拆单尺寸。

## 2. 基本约定

1. 图纸单位：毫米。
2. 字符编码：优先 UTF-8；如存在 GBK 编码，解析器需要在实现阶段验证兼容性。
3. 一个 DXF 文件可以包含多个柜体。
4. 柜体编号必须唯一。
5. CAD 中的材料编码应能与价目表 `itemCode` 或 `itemName` 匹配。
6. 优先读取块属性，其次读取结构化文本标注，再读取尺寸标注。

## 3. 图层约定

MVP 推荐以下图层：

| 图层名 | 用途 | 必需 |
| --- | --- | --- |
| `CABINET_PANEL` | 板件轮廓或板件块 | 是 |
| `CABINET_TEXT` | 柜体、板件、材料等结构化文本 | 是 |
| `CABINET_DIM` | 尺寸标注 | 否 |
| `CABINET_HARDWARE` | 五金块或五金文本 | 否 |
| `CABINET_EDGE` | 封边标注 | 否 |
| `CABINET_IGNORE` | 明确忽略的辅助图元 | 否 |

解析时仅处理约定图层。其他图层默认忽略，并在解析报告中列为未处理图层。

## 4. 块约定

优先使用块属性表达结构化数据。

### 4.1 柜体块

块名：`CABINET`

必需属性：

| 属性 | 示例 | 说明 |
| --- | --- | --- |
| `cabinetId` | `C001` | 柜体编号，必须唯一。 |
| `name` | `主卧衣柜` | 柜体名称。 |
| `width` | `1800` | 宽度，单位 mm。 |
| `height` | `2400` | 高度，单位 mm。 |
| `depth` | `600` | 深度，单位 mm。 |
| `quantity` | `1` | 数量。 |

可选属性：

| 属性 | 示例 | 说明 |
| --- | --- | --- |
| `room` | `主卧` | 空间名称。 |
| `materialCode` | `BOARD-18-WHITE` | 默认板材编码。 |
| `note` | `含顶柜` | 备注。 |

### 4.2 板件块

块名：`PANEL`

必需属性：

| 属性 | 示例 | 说明 |
| --- | --- | --- |
| `cabinetId` | `C001` | 所属柜体编号。 |
| `panelId` | `P001` | 板件编号。 |
| `name` | `左侧板` | 板件名称。 |
| `length` | `2400` | 长度，单位 mm。 |
| `width` | `600` | 宽度，单位 mm。 |
| `thickness` | `18` | 厚度，单位 mm。 |
| `quantity` | `2` | 数量。 |
| `materialCode` | `BOARD-18-WHITE` | 材料编码。 |

可选属性：

| 属性 | 示例 | 说明 |
| --- | --- | --- |
| `edgeBanding` | `L1,L2,W1,W2` | 封边边。 |
| `edgeMaterialCode` | `EDGE-22-WHITE` | 封边材料编码。 |
| `processCode` | `DRILL_STD` | 加工规则编码。 |

### 4.3 五金块

块名：`HARDWARE`

必需属性：

| 属性 | 示例 | 说明 |
| --- | --- | --- |
| `cabinetId` | `C001` | 所属柜体编号。 |
| `hardwareCode` | `HINGE-STD` | 五金编码。 |
| `name` | `铰链` | 五金名称。 |
| `quantity` | `4` | 数量。 |

## 5. 文本标注约定

如果图纸无法使用块属性，可使用结构化文本。文本放在 `CABINET_TEXT` 图层。

推荐格式：

```text
CAB|id=C001|name=主卧衣柜|room=主卧|w=1800|h=2400|d=600|qty=1|mat=BOARD-18-WHITE
PANEL|cab=C001|id=P001|name=左侧板|l=2400|w=600|t=18|qty=2|mat=BOARD-18-WHITE|edge=L1,L2,W1,W2|edgeMat=EDGE-22-WHITE
HW|cab=C001|code=HINGE-STD|name=铰链|qty=4
```

解析规则：

1. 使用 `|` 分隔字段。
2. 第一个片段为记录类型：`CAB`、`PANEL`、`HW`。
3. 字段使用 `key=value`。
4. 数字字段必须为正数。
5. 未识别字段保留到 `extra`，不参与 MVP 报价。

## 6. 尺寸标注约定

尺寸标注可作为辅助尺寸来源，但不作为 MVP 的唯一可信数据来源。

优先级：

1. 块属性尺寸。
2. 结构化文本尺寸。
3. 尺寸标注。

如果尺寸标注与块属性或文本标注冲突，系统应提示警告，并以结构化数据为准。

## 7. 实际施工图启发式解析

如果转换后的 DXF 中没有结构化 `CAB`、`PANEL`、`HW` 文本或标准块属性，系统会进入启发式解析模式。

启发式解析输入：

1. `TEXT` / `MTEXT` 文本。
2. `INSERT` 块名和所在图层。
3. `DIMENSION` 标注，用于提取可计算的长宽厚候选。

当前识别规则：

| 类型 | 识别来源 | 示例 | 输出 |
| --- | --- | --- | --- |
| 柜体 | 文本包含 `柜`、`水吧台`、`吧台` | `地下室储物柜-1`、`鞋柜`、`地下室书柜高2715` | `Cabinet`，尺寸缺失处填 0 并警告 |
| 板件/材料 | 文本包含板件关键词 | `活动层板`、`岩板背板`、`门板`、`岩板台面`、`玻璃挡板` | `Panel` 和 `MaterialTakeoffItem` |
| 五金 | 文本或块名包含五金关键词 | `LED灯带`、`轨道插座`、`海蒂诗三节轨`、`铰链`、`拉手` | `HardwareItem` 和 `MaterialTakeoffItem` |
| 配件 | 文本包含配件关键词 | `配电箱`、`电箱`、`风口`、`全身镜` | `HardwareItem` 和 `MaterialTakeoffItem`，类别标记为配件 |
| 长宽高/尺寸 | 文本包含明确尺寸表达 | `800x600x18mm`、`长800宽600高2400`、`宽600高720深350` | 写入 `lengthMm`、`widthMm`、`heightMm`、`thicknessMm` 和 `dimensionSourceText` |
| 尺寸标注候选 | 邻近 `DIMENSION` 标注，可从标注点计算距离 | 水平 800、垂直 600、厚度 18 | 写入候选 `lengthMm`、`widthMm`、`thicknessMm` 和 `dimensionSourceText` |
| 规格/厚度 | 文本包含厚度或规格表达 | `18mm`、`18厚`、`板厚18`、`岩板12mm` | 写入 `spec`、`thicknessMm` 和 `specSourceText` |

启发式解析限制：

1. 数量按文字或块出现次数聚合，可能需要人工合并或拆分。
2. 所属柜体按最近柜体文字估算，无法保证完全准确。
3. 板件长、宽、高不会从任意几何线条自动拆算；只能从结构化字段、明确文字表达或邻近 `DIMENSION` 候选写入材料清单。
4. 板厚/规格优先从明确文字中提取；没有文字时可使用邻近常见板厚尺寸标注作为候选，但仍需人工确认。
5. 材料编码没有明确来源时标记为 `材料待确认`，不强行匹配价目表。
6. 报价前必须人工补全板件尺寸、材料编码和价目表匹配关系。
7. 系统会输出 `DXF_ACTUAL_DRAWING_HEURISTIC`、`DXF_PANEL_DIMENSIONS_INCOMPLETE` 和 `DXF_DIMENSIONS_REFERENCE_ONLY` 等警告。

## 8. 解析输出

CAD 解析应输出结构化数据：

```json
{
  "projectDrawing": {
    "unit": "mm",
    "sourceFormat": "dwg",
    "sourceFileName": "云之湾20260610-地下室柜(1).dwg",
    "convertedFrom": "dwg"
  },
  "cabinets": [
    {
      "cabinetId": "C001",
      "name": "主卧衣柜",
      "room": "主卧",
      "width": 1800,
      "height": 2400,
      "depth": 600,
      "quantity": 1
    }
  ],
  "panels": [
    {
      "cabinetId": "C001",
      "panelId": "P001",
      "name": "左侧板",
      "length": 2400,
      "width": 600,
      "thickness": 18,
      "quantity": 2,
      "materialCode": "BOARD-18-WHITE",
      "edgeBanding": ["L1", "L2", "W1", "W2"],
      "edgeMaterialCode": "EDGE-22-WHITE"
    }
  ],
  "hardware": [
    {
      "cabinetId": "C001",
      "hardwareCode": "HINGE-STD",
      "name": "铰链",
      "quantity": 4
    }
  ],
  "materialTakeoff": [
    {
      "id": "MTO-P-001",
      "kind": "panel",
      "name": "岩板背板",
      "materialHint": "岩板",
      "cabinetId": "CAB-001",
      "quantity": 1,
      "unit": "pcs",
      "lengthMm": 800,
      "widthMm": 600,
      "thicknessMm": 18,
      "materialStatus": "unconfirmed",
      "sourceLayer": "YQ_TEXT",
      "sourceText": "岩板背板800x600x18mm",
      "dimensionSourceText": "岩板背板800x600x18mm",
      "confidence": "medium",
      "note": "从普通文字标注识别；材料需要人工确认。"
    }
  ],
  "warnings": []
}
```

## 9. 解析限制

MVP 不支持：

1. 任意 DWG 文件解析。
2. 从无标注线条中自动识别板件。
3. 自动理解全部设计师自由文本。
4. 自动识别弧形、异形、斜切等复杂板件加工。
5. 从尺寸标注自动拆算完整板件清单。
6. 跨图框、多比例、多单位混合图纸。
7. 未安装转换工具时直接读取 DWG 二进制文件。
8. 仅凭 DWG 缩略图识别柜体和报价字段。

## 9.1 实际素材中仍需人工确认的情况

以下情况需要人工确认或通过后续图纸规范增强：

1. 图层名是否有柜体、板件、尺寸、文字分类。
2. 是否存在可读取块名或块属性。
3. 柜体编号是否有稳定格式。
4. 房间/区域是否来自文件名、图框标题栏、文字标注还是图层。
5. 柜体尺寸是尺寸标注、自由文字还是图形几何。
6. 材料、封边、五金是否出现在图纸中，还是需要由价目表或人工补全。

## 10. 已确认决策

1. 采用上述块名和属性名作为 MVP 标准。
2. 允许只用结构化文本标注，不强制使用 CAD 块属性。
3. MVP 要求使用稳定材料编码匹配价目表；启发式产生的 `AUTO-*` 编码需要人工映射或在价目表中补齐。
4. 当前兼容已验证真实样本中的图层、文本和块名提取，但不把它声明为通用 CAD 规范。
