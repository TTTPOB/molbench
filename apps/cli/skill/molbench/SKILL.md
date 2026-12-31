---
name: molbench
description: 用 molbench CLI 在共享工作区查找文件、读取材料、与用户共同审阅具体位置、比较候选、提交修改和保存工程。适用于核对引物位点、比较克隆方案、审阅或解释测序结果。
---

# MolBench

单次操作直接用 shell。离线找命令用 `molbench --help` 或按英文关键词搜 `molbench help --search <text>`。想一起看几条命令的简明用法和例子，试试 `molbench help inspectWorkspace py link`。查单条命令的参数、坐标和回执用 `molbench <command> --help`。

## 找到目标

用 `molbench session show` 核对工作区 ID 和 bridge 地址。首次连接用 `molbench setup`，临时切换用 `--session`，必要时加 `--bridge`。连接失败时核对地址和工作区；协议不匹配时用 `molbench --version` 核对版本和协议指纹。

`molbench inspectWorkspace --json` 不传 `--doc`，只列已打开的文档，可能含未保存改动。`--content` 会改变列表路径：

- `meta`（默认）：`result.documents`。
- `full`：改读 `result.workspace.openedDocuments`。按 `documentKey` 查 `projectDetails` 的 `name`、已确认的 `description` 和 `scheme.target`；与 `projectDetails` 同级的 `hasDescriptionDraft` 只表示是否有说明草稿。

没有草稿也可能有未提交候选。用同一文档的 `preview.previewId` 查摘要：`molbench inspectPreview --doc <documentKey> --previewId <previewId> --json`。例如，待审的工程说明在默认摘要 `result.candidates[].projectDetails.description` 中，需要整份工程时再加 `--content full`。工作区候选用 `result.workspace.pendingDocument.previewId`，省去 `--doc`。

列表为空也能找文件：

- `molbench root list` 列挂载目录，`molbench search <关键词>` 查文件索引。留意索引状态和扫描错误，漏扫或过期会漏掉结果。本机目录缺索引或需刷新时用 `molbench index <rootId>`。
- 用本机挂载路径拼上 `relPath`，目录外的路径可向用户核对。原生文件是二进制，不是 JSON。用 `molbench inspect-file --path <路径> --json` 读磁盘工程的 `result.projectDetails`（`name`、`description`），区别于工作区和索引值。需要打开时用 `molbench open --path <路径>`。
- GenBank、FASTA、SnapGene 等先用 `molbench convert --path <原文件> --out <新文件.mbmol>` 转换，再打开输出文件。多记录用 `.mbproj` 将全部记录存为一个工程的起始材料，或用 `--record 2` 选第 2 条另存为 `.mbmol`。转换不打开文档，注意检查回执中的解析和元数据损失提示。

用 `molbench inspectSequence --doc <documentKey> --all --content meta --json` 列材料和验证文件（`verificationFiles`）。查标注位置用 `--content annotations`，读已挂载的验证记录用 `inspectVerification`。

连续操作用 `--doc` 指定文档键，不用 `viewKey`。`molbench use <documentKey>` 仅对当前 bridge 和工作区的 `(needs --doc)` 命令生效，读命令通常默认读活动文档。

## 串联命令

多次调用或传结构化参数优先用 `molbench py`，按注册名调用，如 `commitCandidate`、`searchLibrary`。`link` 等本机命令用 shell。例：列出未保存改动的文档键。

```sh
molbench py - <<'PY'
import molbench
with molbench.connect() as mb:
    for doc in mb.inspectWorkspace(content="meta").result["documents"]:
        if doc["dirty"]:
            print(doc["documentKey"])
PY
```

命令失败会抛出 `molbench.MolbenchError`，可查 `code`、`params` 和 `details`。未捕获时脚本以非零状态退出，之前成功的操作不会回滚。若写入后连接中断、没收到回执，先重读状态再决定从哪一步继续。

## 和用户一起看

浏览器和 Agent 的选区独立。沿用人的选区时，读 `inspectWorkspace` 的 `selections.browser.selection` 或 `inspectSequence` 的 `selections.browser`，再显式传材料 ID 和坐标。说明核对范围、依据和未覆盖部分。优先给链接让用户自行跳转，受邀再切换视图。

用 `molbench link --doc <documentKey>` 加目标生成链接。工程中用 `--sequenceId` 指明材料。优先选 `--annotation`、`--primer` 或 `--step` 之一，可附 `--range` 作后备；同名难以区分时直接用范围。链接的 `--range 11-20` 从 1 起、含两端，对应命令的 `--span` 从 0 起、左闭右开 `[10,20)`。

链接按已挂载目录中的文件定位。文件尚未绑定到这类位置时，给出文档名、材料和坐标即可，不为生成链接擅自保存。若只返回 `/go#…`，请用户先在浏览器打开工作区，再重新生成链接。不要用 `session show` 的 bridge 地址拼接，SSH 转发下网页地址可能不同。

## 预览、确认和保存

1. **预览。** 用 `preview*` 比较输入、改动和警告。直接解析 JSON 回执，避免截断关键字段。按 `result.omitted[].fetch` 补读，必要时给 `inspectPreview` 加 `--content full`。只比较就停在预览。
2. **提交。** 确认方案后按回执运行 `molbench commit <candidateId>`。文档候选用 `--doc` 指定来源，打开或新建只需候选 ID。保存前核对回执中的 `documentKey` 和目标文档。首次修改新文档前先读 `inspectWorkspace`。已有共享草稿时，先和编辑者商定保留（`confirmDraft`）或放弃（`cancelDraft`）。
3. **保存。** 提交只更新工作区。用 `molbench save --doc <documentKey> --json` 写回绑定文件，首次绑定加 `--path <路径>`。按保存回执和 `dirty` 判断是否写回。`molbench export --doc <documentKey> --out <新路径> --format native` 只写副本，不改变绑定和保存点。覆盖已有文件前先征得同意，再加 `--force`。

写入失败时保留文档。磁盘文件变过，先核对外部修改；环境不匹配时回原环境保存，或导出副本。遇到 `BROWSER_REQUIRED` 请用户打开工作台，未绑定的文档也可用 `save --path`。

**输出完整图谱**：`molbench export --doc <documentKey> --sequenceId 1 --format svg --kind circular --textMode paths --out ./map.svg --json`。线性图用 `--kind linear`。跨机插图和打印优先 `paths`（轮廓不可按文字编辑）；要搜索或编辑文字用 `text`（内嵌字体可能被阅读器替换）。可加 `--width 800 --language en`，默认宽 1000 px、中文。无需打开网页；使用会话已确认版本和默认图层，不复制浏览器偏好或选区。先处理草稿与目标材料的待重算状态，不能为导出擅自确认、丢弃或覆盖。

- `HUMAN_EDIT_PENDING`：等 `params.retryAfterMs` 毫秒再重读。遇到 `AGENT_VIEW_STALE` 或 `STALE_REVISION`，也先重读目标，确认改动仍适用。CLI 自行管理 `baseRevision`。
- 候选过期或预览不存在时，先核对原文档和预览编号，获授权才重新预览。提交会截断或裁剪历史时，说明影响，按回执要求保存，征得同意后按 `molbench commit --help` 重试。

升级 CLI 后用 `molbench setup skill` 更新本指南，沿用安装时的 `--dir`（如有）。
