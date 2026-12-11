# Architecture

- **apps/workbench**: React browser application; opens, displays, edits, and saves documents.
- **apps/bridge**: local Node service; owns document sessions, command execution, drafts, and history. Sends state changes to connected clients.
- **apps/cli**: command-line client for the document service.
- **packages**: shared controller and file codecs (core), wire schema (protocol), service configuration (config), UI and circular-map rendering (ui and ove), translations (i18n), and utilities (utils).
- **services/algorithm-api**: FastAPI application for sequence file conversion and analysis.

The browser and CLI send document commands to the bridge. The browser receives session updates and renders the current document. The bridge and browser call the algorithm API for operations that require it. Clients read and write files in their own environments; the bridge records session recovery state separately.
