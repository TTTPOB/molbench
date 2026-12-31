<p align="left">
  <img src="apps/workbench/public/logo.svg" alt="MolBench logo" width="64" height="64" />
</p>

# MolBench

English | [简体中文](README.zh.md)

MolBench is a local, file-driven molecular cloning workbench designed for a human biologist and an AI Agent to work together in one live workspace.

**[Interactive Browser Demo](https://tttpob.github.io/molbench/)** · [User Guide](docs/USER_GUIDE.md) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md)

> [!NOTE]
> **Rapid development / early dogfood stage:** MolBench is under active development and currently preparing for daily dogfood use. Documentation is still sparse, and internal commands, bridge contracts, and project file formats may change without backward-compatibility guarantees until the format stabilizes.

## Features

- **Shared human + Agent workspace:** The browser workbench and CLI connect to the same local session, sharing document state, non-destructive previews, explicit candidate commits, and unified undo/redo history while keeping selections and carets independent and mutually visible.
- **Synchronized graph and sequence views:** The cloning process graph, circular map, linear map, sequence rows, and alignment views update from one shared editor core.
- **Broad cloning workflow coverage:** Includes PCR, Gibson, In-Fusion, In-Vivo assembly, overlap-extension PCR, restriction digest and ligation, Golden Gate, homologous recombination, CRISPR, Cre-lox, recombinase, Gateway, and oligo annealing / polymerase fill-in.
- **Native project files and standard formats:** Save complete cloning state (history, annotations, primers, attachments) as `.mbproj` or `.mbmol`. Import GenBank (`.gb`/`.gbk`/`.genbank`), FASTA (`.fa`/`.fas`/`.fasta`/`.fna`), SnapGene (`.dna`, read-only), EMBL, and ApE; verify Sanger traces with `.ab1`; import primers from CSV/TSV; export standard sequences as GenBank or FASTA.
- **Local-first and multi-session ready:** No cloud account or central database. One local service can host multiple isolated workspace sessions and can be reached over SSH port forwarding.

## Quickstart

### Prerequisites

- **Node.js >= 22.18** with Corepack enabled (Yarn 4.18.0 is pinned in `package.json`)
- **Python >= 3.11 (< 4)** and [**uv**](https://docs.astral.sh/uv/)
- *(Optional, Linux x86_64)* **MARS** for circular Sanger trace alignment (linear alignment works out of the box via Biopython)

### Install and run locally

From the repository root:

```sh
corepack yarn install --immutable
uv sync --locked --no-default-groups
node scripts/dev.ts
```

When no custom config file is present, `node scripts/dev.ts` starts all three local services on their default ports (press `Ctrl+C` to stop all three):

| Service | Default local URL |
|---|---|
| Browser workbench | <http://127.0.0.1:18080/> |
| Python algorithm API | <http://127.0.0.1:18081/docs> |
| Document session / Agent bridge | <http://127.0.0.1:18082/health> |

To customize ports, state directory, or proxy/external settings, copy [molbench.example.toml](molbench.example.toml) to `molbench.toml` in the working directory (note: the example file uses `19300`–`19302` for isolated instances), or point `MOLBENCH_CONFIG` at a TOML file. Environment variables of the form `MOLBENCH_<SECTION>__<KEY>` override file values; restart the launcher after changing config.

To enable circular Sanger alignment on Linux x86_64:

```sh
corepack yarn tools:install:mars
```

### Remote server over SSH

The services listen on loopback only. Forward the workbench port from your local machine using the **same local port** as the remote workbench:

```sh
ssh -L 18080:127.0.0.1:18080 <server>
```

Then open <http://localhost:18080/> in your local browser. The workbench proxies both the bridge (`/collab`) and algorithm API (`/api`), so you do not need to forward the other two ports.

### Using the CLI and AI Agents

Run directly from a source checkout:

```sh
node apps/cli/bin/molbench.ts --help
```

Or build and install the standalone zero-dependency CLI package (requires Node.js >= 22; keep CLI and server on the same revision, checkable via `molbench --version`):

```sh
corepack yarn build:cli
npm install -g ./dist/cli/molbench-cli-*.tgz
```

Connect the CLI to a workspace (create or copy a workspace ID/link from the browser, or pass `--new`):

```sh
molbench setup
# Non-interactive example:
molbench setup --bridge http://127.0.0.1:18082 --session <WORKSPACE_ID_OR_URL> --yes
molbench session show
```

Install the bundled Agent skill so coding Agents know how to drive MolBench (defaults to `~/.agents/skills/molbench/SKILL.md`; pass `--dir "$HOME/.claude/skills"` for Claude Code; re-run after upgrading the CLI):

```sh
molbench setup skill --yes
```

Common workflow commands (run `molbench <command> --help` offline for full options):

```sh
molbench open --path ./build.mbproj
molbench inspectWorkspace --json
molbench inspectSequence --doc "$DOC" --all --content meta
molbench previewOperation --doc "$DOC" --method pcr --inputIds 1 --primerIds 4,5
molbench commit <candidateId> --doc "$DOC"
molbench save --doc "$DOC" --json
molbench link --doc "$DOC" --sequenceId 1 --range 1201-1260
```

## How the Browser and CLI Work Together

```text
Browser UI (React + FSA)  <── HTTP / SSE ──>  Node Bridge (authoritative session)  <── HTTP / SSE ──>  CLI / AI Agent
                                                      │
                                                      ▼
                                        Python Algorithm API (FastAPI)
```

- **One authoritative session:** The Node bridge owns each workspace's live documents, drafts, undo/redo history, revisions, and recovery journal. The browser UI and CLI are peer viewports over the same session.
- **Shared preview -> confirm -> commit:** Both humans and Agents generate non-destructive previews first and commit an explicit candidate ID checked against its base revision. Selections and carets are mutually visible across viewports, while Agent commands always address explicit coordinates.
- **Live edit coordination:** Browser typing updates optimistically and holds a short editing lease. If an Agent tries to write while a human is actively typing—or without re-reading after a change—the bridge returns an explicit conflict (`HUMAN_EDIT_PENDING` or `AGENT_VIEW_STALE`) instead of silently overwriting work.
- **File ownership and recovery:** The bridge never touches user project paths directly. Each viewport reads and writes bytes in its own environment (the browser via File System Access, the CLI via local filesystem paths), and only a real write acknowledgement advances the saved point. Session journal recovery survives browser refreshes and service restarts, but it is **not** a substitute for saving `.mbproj`/`.mbmol` files to disk.
- **Single active browser viewport per workspace:** Opening the same workspace in a second browser tab asks the old tab to flush pending edits and then takes over the browser viewport.

## Browser File Access (FSA) Limitations

Because MolBench is file-driven and avoids a server-side file database, the browser relies on the **File System Access (FSA) API** for direct folder browsing and in-place saving. Keep these practical limits in mind:

- **Secure context is required to start:** The workbench checks `window.isSecureContext` on startup. It works on `localhost`, `127.0.0.1`, or `HTTPS`, but will refuse to start over plain HTTP on a remote LAN IP. For remote machines, use SSH port forwarding to `localhost` or terminate HTTPS in front of the service.
- **Chromium desktop browsers for full FSA:** Direct directory authorization and in-place file writes require `showDirectoryPicker` / `showOpenFilePicker` / `showSaveFilePicker` (supported on desktop Chrome, Edge, and other Chromium-based browsers). In browsers without these APIs (such as current Firefox or Safari), you can still upload files to open them, but saving falls back to downloading a copy—a browser download does **not** count as an in-place save acknowledgement, and Agents cannot save browser-bound documents through that fallback.
- **Permission re-prompts across sessions:** Directory handles stay in browser IndexedDB (never sent to the Node server). Unless your browser grants persistent permission (such as Chrome 122+ "Allow on every visit"), refreshing or reopening the browser restores open document state from the session journal, but you will need to click to re-authorize folder access before browsing or saving files again.
- **Scoped folder access only:** The browser can only read and write inside folders you explicitly authorize, never arbitrary absolute paths. Directory scans automatically skip dot-prefixed entries and common dependency folders (`node_modules`, `bower_components`, `venv`, `__pycache__`, `site-packages`; configurable in `molbench.toml`). Browser and CLI share root identity via a `.molbench-root` marker.
- **Cross-viewport save boundaries:** A browser can overwrite a CLI-opened file in place only when that file lives inside an authorized, writable folder (otherwise use Save As). Conversely, the CLI cannot use `save --path` to rebind a browser-bound document, and saving a browser-bound document from the CLI requires an online browser viewport with write permission.

## Development

MolBench originally started from OpenCloning and Open Vector Editor (OVE). Because the upstream architecture was relatively complex and building a real-time shared human + Agent workbench required extensive rewrites, structural changes, and deliberate simplifications (an owned sequence editor core, Protobuf wire schema, local Node session bridge, CLI, and native project envelopes), **MolBench is now an independent project and we do not plan to merge changes back upstream.**

Documentation is still catching up with rapid dogfood-stage development. For local development checks and system structure, see [Contributing](CONTRIBUTING.md) and [Architecture](docs/ARCHITECTURE.md).

## Licenses and Acknowledgments

MolBench owes significant inspiration and its algorithmic starting point to [**OpenCloning**](https://github.com/manulera/OpenCloning_frontend), along with [**Open Vector Editor (OVE)**](https://github.com/TeselaGen/tg-oss), [**pydna**](https://github.com/pydna-group/pydna), and [**Primer3 / primer3-py**](https://github.com/libnano/primer3-py).

- **Original code and inherited OpenCloning / OVE code:** MIT ([LICENSE](LICENSE), [services/algorithm-api/LICENSE](services/algorithm-api/LICENSE), [packages/ui/src/editor/maps/circular/LICENSE](packages/ui/src/editor/maps/circular/LICENSE)).
- **Browser workbench and standalone CLI bundles:** Permissive dependencies (MIT / Apache-2.0 / BSD / ISC) plus `elkjs` under **EPL-2.0**—no GPL dependencies are bundled into the browser or CLI distributions. See [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
- **Local Python algorithm service (`services/algorithm-api`):** Vendors `pydna` (**BSD-3-Clause**, [vendor/pydna/LICENSE.txt](vendor/pydna/LICENSE.txt)) and `primer3-py` / `libprimer3` (**GPL-2.0-or-later**, [vendor/primer3-py/LICENSE](vendor/primer3-py/LICENSE)).

