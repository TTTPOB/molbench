<p align="left">
  <img src="apps/workbench/public/logo.svg" alt="MolBench logo" width="64" height="64" />
</p>

# MolBench

[English](README.md) | 简体中文

MolBench 是一个本地、文件驱动的分子克隆工作台，专为人类生物学家与 AI Agent 在同一实时工作区协同设计与验证克隆方案而构建。

**[在线交互 Demo](https://tttpob.github.io/molbench/)** · [用户手册](docs/USER_GUIDE.md) · [系统架构](docs/ARCHITECTURE.md) · [参与贡献](CONTRIBUTING.md)

> [!NOTE]
> **快速开发 / 早期 dogfood 阶段：** MolBench 目前处于高频迭代与日常自用（dogfood）准备阶段，文档仍在补齐中；在格式冻结之前，内部命令、协议契约与项目文件结构都可能发生破坏性变更，暂不承诺旧存档兼容。

## 核心特性

- **人机共享工作台：** 浏览器工作台与 CLI 连接至同一本地会话，共享文档状态、非破坏性预览、显式候选提交与统一撤销/重做历史；双方选区与光标各自独立且彼此可见。
- **图谱与序列实时同步：** 克隆流程图谱、环形图、线性图、碱基序列行与测序比对视图由同一套自研编辑核心驱动。
- **覆盖主流分子克隆操作：** 支持 PCR、Gibson、In-Fusion、In-Vivo 组装、重叠延伸 PCR、限制性酶切与连接、Golden Gate、同源重组、CRISPR、Cre-lox、定点重组酶、Gateway，以及寡核苷酸退火与聚合酶填平。
- **原生工程文件与标准格式互操作：** 原生 `.mbproj`（完整克隆项目，含历史、注释、引物与附件）和 `.mbmol`（单分子）；支持导入 GenBank（`.gb`/`.gbk`/`.genbank`）、FASTA（`.fa`/`.fas`/`.fasta`/`.fna`）、SnapGene（`.dna`，只读导入）、EMBL 与 ApE；测序验证支持 `.ab1`；引物支持 CSV/TSV 导入；序列可导出为 GenBank 或 FASTA。
- **本地优先与多会话隔离：** 无需云端账号或集中数据库；单个本地服务可承载多个互相隔离的工作区会话，并支持通过 SSH 端口转发远程使用。

## 快速开始

### 环境要求

- **Node.js >= 22.18** 并启用 Corepack（`package.json` 固定使用 Yarn 4.18.0）
- **Python >= 3.11（< 4）** 与 [**uv**](https://docs.astral.sh/uv/)
- *（可选，仅 Linux x86_64）* **MARS**，用于环状参考序列的 Sanger 测序比对（线性比对内置 Biopython，开箱即用）

### 安装并本地启动

在仓库根目录执行：

```sh
corepack yarn install --immutable
uv sync --locked --no-default-groups
node scripts/dev.ts
```

未配置自定义实例文件时，`node scripts/dev.ts` 会按默认端口启动全部三项本地服务（按 `Ctrl+C` 同步停止）：

| 服务 | 默认本地地址 |
|---|---|
| 浏览器工作台 | <http://127.0.0.1:18080/> |
| Python 算法 API | <http://127.0.0.1:18081/docs> |
| 文档会话 / Agent Bridge | <http://127.0.0.1:18082/health> |

如需自定义端口、状态目录或代理/外网策略，可将 [molbench.example.toml](molbench.example.toml) 复制为当前工作目录的 `molbench.toml`（注意：示例文件使用 `19300`–`19302` 便于隔离实例），或通过 `MOLBENCH_CONFIG` 指定配置文件。环境变量 `MOLBENCH_<表>__<字段>` 会覆盖文件值；修改配置后需重启启动器。

在 Linux x86_64 上可选安装 MARS 以启用环状 Sanger 比对：

```sh
corepack yarn tools:install:mars
```

### 通过 SSH 远程使用

本地服务仅监听回环地址。在个人电脑上转发工作台端口，且**本地端口必须与远端工作台端口一致**：

```sh
ssh -L 18080:127.0.0.1:18080 <server>
```

随后在本地浏览器打开 <http://localhost:18080/> 即可。工作台会自动转发 Bridge（`/collab`）与算法服务（`/api`），无需另外转发另外两个端口。

### 使用 CLI 与 AI Agent

直接从源码仓库运行：

```sh
node apps/cli/bin/molbench.ts --help
```

也可以构建并全局安装零运行时 JS 依赖的独立 CLI 包（需 Node.js >= 22；保持 CLI 与服务端版本一致，可用 `molbench --version` 核对协议指纹）：

```sh
corepack yarn build:cli
npm install -g ./dist/cli/molbench-cli-*.tgz
```

将 CLI 连接到工作区（在浏览器新建或复制工作区 ID/链接，或用 `--new` 直接新建）：

```sh
molbench setup
# Non-interactive example:
molbench setup --bridge http://127.0.0.1:18082 --session <WORKSPACE_ID_OR_URL> --yes
molbench session show
```

安装随包附带的 Agent Skill，让编程 Agent 直接驱动 MolBench（默认写入 `~/.agents/skills/molbench/SKILL.md`；给 Claude Code 可加 `--dir "$HOME/.claude/skills"`；升级 CLI 后重新运行刷新）：

```sh
molbench setup skill --yes
```

常用工作流命令（离线运行 `molbench <command> --help` 查看完整参数）：

```sh
molbench open --path ./build.mbproj
molbench inspectWorkspace --json
molbench inspectSequence --doc "$DOC" --all --content meta
molbench previewOperation --doc "$DOC" --method pcr --inputIds 1 --primerIds 4,5
molbench commit <candidateId> --doc "$DOC"
molbench save --doc "$DOC" --json
molbench link --doc "$DOC" --sequenceId 1 --range 1201-1260
```

## 网页端与 CLI 端的关系

```text
Browser UI (React + FSA)  <── HTTP / SSE ──>  Node Bridge (authoritative session)  <── HTTP / SSE ──>  CLI / AI Agent
                                                      │
                                                      ▼
                                        Python Algorithm API (FastAPI)
```

- **单一权威会话：** Node Bridge 持有工作区中每份文档的权威状态、草稿、撤销/重做历史、修订号与恢复日志；浏览器网页与 CLI 都是接入同一会话的对等视口。
- **共享预览 → 确认 → 提交：** 人类与 Agent 都先生成非破坏性预览候选，再按明确候选 ID 与基线修订号提交。双方光标与选区跨端互可见，而 Agent 写入始终使用显式坐标，不会隐式借用人类选区。
- **实时编辑保护：** 浏览器编辑即时乐观生效并持有短暂编辑租约；若 Agent 在人类正在输入时、或未重新读取最新变更就发起写入，Bridge 会返回明确冲突错误（`HUMAN_EDIT_PENDING` 或 `AGENT_VIEW_STALE`），防止静默覆盖。
- **文件归属与恢复边界：** Bridge 服务端本身不直接读写用户项目路径；浏览器通过 File System Access 读写、CLI 直接读写本机路径，且只有真实写盘回执成功后才会推进保存点。会话日志可抵御页面刷新或服务重启，但**不能替代**将 `.mbproj`/`.mbmol` 明确保存到磁盘。
- **单活动浏览器视口：** 同一工作区同时仅维持一个活动浏览器页面；新标签打开同一工作区会先请求旧标签刷出未同步编辑，再接管浏览器视口。

## 浏览器本地文件访问（FSA）限制

由于 MolBench 采用本地文件驱动而非服务端文件库，浏览器依赖 **File System Access (FSA) API** 实现目录浏览与原位保存。使用前请注意以下实际限制：

- **启动硬性依赖安全上下文：** 工作台启动时会检查 `window.isSecureContext`，支持 `localhost`、`127.0.0.1` 或 `HTTPS`，但通过纯 HTTP 局域网 IP 访问会被直接拦截。远程使用请通过上述 SSH 本地端口转发或前置 HTTPS。
- **完整 FSA 需桌面 Chromium 浏览器：** 常驻目录授权与原位覆写依赖 `showDirectoryPicker` / `showOpenFilePicker` / `showSaveFilePicker`（目前桌面 Chrome、Edge 等 Chromium 内核浏览器完整支持）。在未提供这些 API 的浏览器（如当前的 Firefox 或 Safari）中仍可上传打开文件，但保存会退化为下载副本——**浏览器下载不会触发原位保存回执**，且 Agent 无法借此写回浏览器绑定文档。
- **跨会话权限续签：** 目录句柄只存于浏览器 IndexedDB（不会发给 Node 服务端）。除非浏览器授予持久化权限（如 Chrome 122+ 的“每次访问时允许”），刷新或重启浏览器后虽然能从会话恢复已打开内容，但再次枚举目录或读写文件仍需点击重新授权。
- **仅限已授权目录范围：** 浏览器只能访问显式授权的根目录及其子目录，无法随意访问绝对路径；目录扫描默认跳过点前缀项及 `node_modules`、`bower_components`、`venv`、`__pycache__`、`site-packages`（可在 `molbench.toml` 调整）。浏览器与 CLI 通过 `.molbench-root` 标记共享根目录标识。
- **跨端保存绑定边界：** 仅当 CLI 打开的文件位于浏览器已授权且可写的目录内时，浏览器才能原位写回（否则走另存为）；反过来，CLI 也不能用 `save --path` 强行改绑浏览器绑定文档，且通过 CLI 保存浏览器绑定文档时要求浏览器视口在线并具备写权限。

## 开发与项目定位

MolBench 最初起步于 OpenCloning 与 Open Vector Editor (OVE)。由于上游结构相对复杂，而为了打造“人 + AI Agent 实时共享工作台”我们对底层做了大量修改、重写与减法（包括自研序列编辑器核心、Protobuf 协议、本地 Node 会话桥接、CLI 以及原生工程文件封装），**MolBench 现在已经是一个独立演进的全新项目，不再考虑合并回上游 OpenCloning。**

当前文档仍在随早期 dogfood 快速迭代逐步补全。本地校验命令与系统结构见 [参与贡献](CONTRIBUTING.md) 与 [系统架构](docs/ARCHITECTURE.md)。

## 许可与致谢

衷心感谢 [**OpenCloning**](https://github.com/manulera/OpenCloning_frontend) 带来的重要灵感与算法起点，以及 [**Open Vector Editor (OVE)**](https://github.com/TeselaGen/tg-oss)、[**pydna**](https://github.com/pydna-group/pydna) 与 [**Primer3 / primer3-py**](https://github.com/libnano/primer3-py) 等优秀开源项目。

- **原创代码及继承的 OpenCloning / OVE 代码：** 采用 MIT 许可（见 [LICENSE](LICENSE)、[services/algorithm-api/LICENSE](services/algorithm-api/LICENSE)、[packages/ui/src/editor/maps/circular/LICENSE](packages/ui/src/editor/maps/circular/LICENSE)）。
- **浏览器工作台与独立 CLI 分发包：** 仅包含宽松许可依赖（MIT / Apache-2.0 / BSD / ISC）与选用 **EPL-2.0** 的 `elkjs`，**不含 GPL 依赖**；完整第三方声明见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。
- **本地 Python 算法服务（`services/algorithm-api`）：** 内置 vendored `pydna`（**BSD-3-Clause**，见 [vendor/pydna/LICENSE.txt](vendor/pydna/LICENSE.txt)）与 `primer3-py` / `libprimer3`（**GPL-2.0-or-later**，见 [vendor/primer3-py/LICENSE](vendor/primer3-py/LICENSE)）。

