# 报价规则说明

状态：已确认，作为 MVP 计价口径。

## 1. 设计原则

1. 价格、费率、公式参数必须配置化。
2. 报价计算逻辑可以写在代码中，但业务参数不能硬编码。
3. 每一条报价明细都必须保留计算依据。
4. 无法匹配材料或规则时，不静默跳过，必须报错或警告。
5. MVP 先覆盖板材、封边、五金、加工费、安装费、损耗、税费或管理费。
6. 未上传价目表时仍输出、允许修正并导出材料清单，但不生成金额报价。
7. 板件尺寸不完整时不允许生成 0 元板材报价。

## 2. 价目表字段

CSV 价目表建议字段：

| 字段 | 必需 | 示例 | 说明 |
| --- | --- | --- | --- |
| `itemCode` | 是 | `BOARD-18-WHITE` | 物料编码，推荐唯一。 |
| `itemName` | 是 | `18mm 白色颗粒板` | 物料名称。 |
| `category` | 是 | `board` | 类别。 |
| `spec` | 是 | `18mm` | 规格。 |
| `unit` | 是 | `m2` | 单位。 |
| `unitPrice` | 是 | `120` | 单价。 |
| `pricingMethod` | 是 | `area` | 计价方式。 |
| `enabled` | 否 | `true` | 是否启用。 |
| `note` | 否 | `E0级` | 备注。 |

推荐类别：

1. `board`：板材。
2. `edge`：封边。
3. `hardware`：五金。
4. `processing`：加工。
5. `installation`：安装。
6. `service`：其他服务费。

推荐计价方式：

1. `area`：按面积。
2. `length`：按长度。
3. `quantity`：按数量。
4. `fixed`：固定费用。
5. `percentage`：按比例。

如果用户未上传 CSV，系统返回 `PRICE_LIST_NOT_PROVIDED` 警告，并展示柜体、板件、五金和材料清单。此时前端禁用“生成报价”按钮，但保留“导出材料清单”能力。

## 3. 报价配置文件

建议文件：`config/pricing-rules.json`

示例：

```json
{
  "currency": "CNY",
  "unitSystem": "mm",
  "rounding": {
    "lineAmountDecimals": 2,
    "totalAmountDecimals": 2
  },
  "board": {
    "wasteRate": 0.05,
    "areaFormula": "length_mm * width_mm / 1000000 * quantity",
    "amountFormula": "area_m2 * unitPrice * (1 + wasteRate)"
  },
  "edgeBanding": {
    "lengthFormula": "edge_length_mm / 1000 * quantity",
    "defaultEdgeMaterialCode": "EDGE-22-WHITE"
  },
  "hardware": {
    "amountFormula": "quantity * unitPrice"
  },
  "processing": {
    "defaultMethod": "per_panel",
    "perPanelAmount": 3
  },
  "installation": {
    "method": "percentage",
    "rate": 0.08,
    "base": "material_and_processing"
  },
  "managementFee": {
    "enabled": false,
    "rate": 0
  },
  "tax": {
    "enabled": false,
    "rate": 0
  }
}
```

说明：公式字符串用于文档和追溯展示；实现阶段可以使用受控计算函数，不应直接执行不可信表达式。

## 4. 板材计价

输入：

1. 板件长度 `length`，单位 mm。
2. 板件宽度 `width`，单位 mm。
3. 数量 `quantity`。
4. 材料编码 `materialCode`。
5. 价目表中的板材单价。

前置校验：

1. `length`、`width`、`thickness` 和 `quantity` 必须大于 0。
2. `materialCode` 必须非空，并能匹配价目表中的 `board` 项。
3. 如果实际施工图启发式解析只识别到材料名称，长宽厚缺失时必须人工补全后再报价；结构化字段、明确文字和邻近尺寸标注候选可带入材料明细，但报价前仍需确认。
4. 校验失败返回 `QUOTE_PANEL_DIMENSION_INCOMPLETE` 或 `QUOTE_PANEL_MATERIAL_INCOMPLETE`，不生成板材明细行。

面积：

```text
area_m2 = length_mm * width_mm / 1000000 * quantity
```

含损耗金额：

```text
board_amount = area_m2 * unit_price * (1 + waste_rate)
```

明细需记录：

1. 板件编号。
2. 板件名称。
3. 材料编码。
4. 面积。
5. 单价。
6. 损耗率。
7. 金额。
8. 公式说明。

## 5. 封边计价

封边边定义：

1. `L1`：长边 1。
2. `L2`：长边 2。
3. `W1`：短边 1。
4. `W2`：短边 2。

封边长度：

```text
edge_length_mm = selected_long_edges * length_mm + selected_short_edges * width_mm
edge_length_m = edge_length_mm / 1000 * quantity
edge_amount = edge_length_m * unit_price
```

如果 CAD 没有指定封边材料，则使用配置中的默认封边材料，并产生警告。

## 6. 五金计价

五金金额：

```text
hardware_amount = quantity * unit_price
```

五金必须能通过 `hardwareCode` 匹配价目表。

## 7. 加工费

MVP 推荐支持两种方式：

1. 按板件数量计费。
2. 按加工编码匹配价目表计费。

默认按板件数量：

```text
processing_amount = panel_count * per_panel_amount
```

如板件存在 `processCode`，可按价目表中的 `processing` 项匹配。

## 8. 安装费

MVP 推荐按材料和加工费的小计比例计算：

```text
installation_amount = (board_amount + edge_amount + hardware_amount + processing_amount) * installation_rate
```

后续可扩展为按投影面积、展开面积、柜体数量或固定费用计价。

## 9. 损耗

MVP 中板材损耗率按板材基础金额计算，并在报价单中单独展示为“损耗”，便于追溯。

默认建议：

```text
waste_rate = 0.05
```

该默认值必须可配置。

损耗金额：

```text
waste_amount = board_base_amount * waste_rate
```

## 10. 税费或管理费

税费：

```text
tax_amount = taxable_subtotal * tax_rate
```

管理费：

```text
management_fee = subtotal * management_rate
```

MVP 默认可以关闭税费和管理费，费率为 0。是否启用由配置决定。

## 11. 总价

```text
subtotal = board_amount + waste_amount + edge_amount + hardware_amount + processing_amount + installation_amount
extra_fee = management_fee + tax_amount
total = subtotal + extra_fee
```

所有金额按配置进行四舍五入。

## 12. 已确认决策

1. 损耗率默认值使用 5%。
2. 安装费默认按材料、封边、五金和加工费小计的 8%。
3. 管理费和税费保留配置字段，但默认关闭。
4. 封边先按四条直边计算，异形封边后续处理。
5. 加工费 MVP 先按板件数量固定收费。
