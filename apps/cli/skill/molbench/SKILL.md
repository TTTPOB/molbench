---
name: molbench
description: 用 molbench CLI 操作共享工作区中的文档：读取材料、比较候选、提交修改和保存工程。适用于核对引物位点、比较克隆方案或解释测序结果。
---

# MolBench

用 `molbench --help` 找命令，用 `molbench <command> --help` 查参数、坐标约定和回执示例。帮助可离线查看。升级 CLI 后，重跑 `molbench setup skill` 更新本指南；安装时指定过 `--dir` 的，沿用原目录。

## 找到工作区和文档

1. 运行 `molbench session show` 核对工作区 ID 和 bridge 地址。首次连接用 `molbench setup`；只想临时切换时，给本次命令传 `--session`，必要时加 `--bridge`。
2. 用 `molbench inspectWorkspace --json` 找到目标文档的 `documentKey`，再用 `molbench inspectSequence --doc <documentKey> --all --content meta` 列出材料。按任务读取相应材料和区间。要沿用浏览器选区，先读取选区，再显式传入材料 ID 和坐标。
3. 读命令通常默认读取活动文档。要连续操作同一份文档，显式传 `--doc <documentKey>`；材料标签的 `viewKey` 不能代替文档键。对于帮助中标有 `(needs --doc)` 的命令，也可以用 `molbench use <documentKey>` 记录目标。这项设置仅对当前 bridge 和工作区生效，不改变读命令的默认目标。

找不到工作区（`CLI_SESSION_REQUIRED`、`SESSION_NOT_FOUND`）时，向用户核对目标 ID；连不上 bridge（`CLI_BRIDGE_UNREACHABLE`）时，检查地址和连通性。遇到 `CLI_PROTOCOL_MISMATCH`，用 `molbench --version` 查看协议指纹，换用与服务匹配的 CLI。

## 给用户指出位置时附上链接

在回复里提到具体的材料、注释、引物、操作步骤或坐标范围时，用 `molbench link` 生成链接附上，用户点开就会跳到那里并选中。参数见 `molbench link --help`。

- 具名对象优先：`--annotation`、`--primer` 或 `--step`，再加 `--range` 作为后备，对方内容改过、名字找不到时会退到坐标。
- 工程里要用 `--sequenceId` 写明材料：同一条注释会被下游材料继承，只写名字分不清是哪一份。
- 输出只有 `/go#…`（stderr 有提示）时，说明这个工作区还没在浏览器里打开过：照样给出这段，并请用户先打开工作区。
- 只有从已添加文件夹里打开的文件才能生成链接。新建还没保存的文档，先 `save --path` 存到已添加的文件夹里。
- 链接只负责跳转，不会改动工程。

## 预览、提交和保存

- **预览改动。** 用相应的 `preview*` 命令生成候选，工程内容此时保持原样。比较候选的输入和改动，留意警告、受删除影响的材料和会失去的历史记录。摘要中的 `omitted` 会说明如何取回详情，例如 `molbench inspectPreview --previewId <previewId> --content full`；目标不是活动文档时加 `--doc`。
- **提交选定的候选。** 如果用户只要求比较，到预览为止。需要修改工程时，按预览回执给出的 `molbench commit <candidateId>` 命令提交所选方案。工程内的候选提交到原文档；打开或新建工程的候选只需候选 ID。提交回执会标明结果。若已有共享草稿，先与编辑者确认是保留（`confirmDraft`）还是放弃（`cancelDraft`）草稿中的修改。
- **写回原文件。** 用 `molbench save --doc <documentKey> --json` 保存，按保存回执和 `dirty` 状态确认是否写回。提交更新的是工作区，保存更新的是绑定文件。需要副本时用 `molbench export --doc <documentKey> --out <新路径> --format native`；导出保留原绑定和保存点。
- **新文档要落成文件时用 `save --path`，不要用 export。** 新建或尚未保存的文档，用 `molbench save --doc <documentKey> --path <文件路径>` 保存；之后网页里的这份文档就绑定到这个文件，用户可以“在文件夹中显示”，也可以直接保存回同一个文件。`export` 只写副本，标签仍是未保存状态。目标已存在时先确认可以覆盖，再加 `--force`。
- **保存失败时保留文档。** `CLI_FILE_CHANGED_ON_DISK` 表示磁盘文件已变动，先核对外部修改，或另行导出副本。`CLI_ENVIRONMENT_MISMATCH`、`CLI_ENVIRONMENT_UNSUPPORTED` 表示当前环境无法写回原文件：回到打开文件的环境保存，或导出副本。遇到 `BROWSER_REQUIRED`，请用户打开工作台，或对尚未绑定文件的文档改用 `save --path`。

## 写入遇到冲突时

脚本用 `--json`，按退出码和回执中的 `code`、`params`、`details` 处理结果。

| 回执 | 下一步 |
| --- | --- |
| `STALE_REVISION` | CLI 管理 `baseRevision`，确认命令尚未执行时会刷新版本并有限重试。若仍收到此错误，重读目标内容，按当前版本决定是否继续。 |
| `HUMAN_EDIT_PENDING` | 等待 `params.retryAfterMs` 毫秒，让浏览器同步编辑；随后重读目标，确认原操作仍适用再发起。若编辑持续进行，与编辑者商定写入时机。 |
| `AGENT_VIEW_STALE` | 上次读取后文档已变化。用 `inspectSequence` 等命令显式重读目标文档，核对变化是否影响本次输入。 |
| `WORKBENCH_COMMANDS_STALE_CANDIDATES` / `PREVIEW_NOT_FOUND` | 用当前输入重新预览，核对候选，再用新的候选 ID 提交。 |
| `REDO_TRUNCATION_REQUIRED` / `HISTORY_CAPACITY_REQUIRED` | 查看哪些历史记录会被截断或裁剪，按回执要求先保存。用户同意后，按 `molbench commit --help` 选择对应选项重试。 |

批量操作中途失败时，保留已成功的回执，从失败处继续判断。连接中断且未收到回执时，先读取当前状态，确认上一次写入是否生效。

## 怎样比较候选、核对结果

**比较引物位点。** 先确认模板和引物是哪一条。若有多个命中，把目标位点与其他命中并列，比较同一条件下各位点退火段的 Tm 和 3′ 端配对情况。保留有错配的命中，说明错配的位置。标明 Tm 的计算方法和条件，把位点结果与全长理想互补的估算、结构预警分开写。条件不同的数值不能按固定温差换算；如果缺少的信息会改变选择，说明具体缺哪一项。

**比较克隆方案。** 从用户要求的方向、边界和接缝出发，逐个核对候选使用的材料、中间体、内部位点、末端相容性和方法条件。说明哪些要求得到满足，哪处重复、方向异常或条件未知会影响选择。分别标明结论来自局部结构、完整模拟还是实验数据。若中间体与预期不符，先查已有测序结果，把差异定位到具体步骤。

**解释验证结果。** 局部编辑先核对接缝，以及预期不变的骨架和边界；差异复杂时用比对定位。有测序读段时，结合异常位置的峰形、邻近质量和其他读段判断。区分“读段支持缺失”和“没有读段覆盖”。报告写清核对了哪些区间、依据是什么、哪些区域仍未覆盖。只需回答局部问题时给出该区间的结论；材料要长期复用时，再讨论是否补做全长验证。
