# Code Study Room Architecture

```text
code-study-room/
├── CLAUDE.md # Single-line pointer (@AGENTS.md) for Claude Code
├── AGENTS.md # Build/test commands, directory ownership, and agent rules
├── docs/
│   ├── spec.md # Design document and task checklist for parallel runs
│   └── units/ # Curated unit knowledge bases (concepts, invariants, common bugs, hints)
├── scripts/
│   └── verify.sh # Local build and test verification script
├── client/ # Browser Application (React + Vite + Tailwind)
│   ├── src/
│   │   ├── core/ # Agent 1: Frontend Core
│   │   │   ├── CodeWorkspace.jsx # In-browser IDE (Monaco Editor) for multi-language coding
│   │   │   ├── PeerDiffViewer.jsx # Side-by-side post-submission code comparison (Monaco diff editor)
│   │   │   ├── RoomLobby.jsx # Solo session launcher and join-code entry
│   │   │   ├── OwnerControls.jsx # Room owner trigger to push all active submissions
│   │   │   └── wsClient.js # WebSocket client with reconnection and backoff logic
│   │   ├── features/ # Agent 3: Secondary Features & UI
│   │   │   ├── QrJoinModal.jsx # Generates a scannable QR code for the session join URL
│   │   │   ├── UnitPicker.jsx # Unit and programming language selector
│   │   │   └── FeedbackPanel.jsx # Displays three-level diagnostic feedback (no points)
│   │   ├── styles/ # Agent 3: Visual styling and layout refinements
│   │   │   └── theme.css
│   │   └── App.jsx # Application shell integrating core and feature modules
│   └── package.json
└── server/ # Agent 2: Backend Services (Node.js)
    ├── src/
    │   ├── index.js # HTTP and WebSocket server entrypoint
    │   ├── roomGateway.js # Join-code room management, heartbeats, and force-submit broadcasts
    │   ├── codeRunner.js # Sandboxed execution client (Judge0 / OnlineCompiler.io)
    │   ├── feedbackEngine.js # Three-stage pipeline: diagnosis, concept retrieval, feedback
    │   └── submissionStore.js # Tracks submissions, diagnostic summaries, and peer review access
    └── package.json
```
