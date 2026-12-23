# Code Study Room Architecture

The main files are listed here. Tests sit next to the code they check.

```text
code-study-room/
├── README.md # What the app is, how to use it and how to put it online
├── render.yaml # Settings for free hosting on Render
├── docs/
│   ├── spec.md # Design document
│   ├── contracts.md # Messages and data shared by the browser and the server
│   ├── design.md # Design tokens and visual rules
│   ├── contributing.md # Setup, tests and writing exercises
│   ├── media/ # Pictures and video for the README
│   └── units/ # Unit knowledge bases (concepts, invariants, common bugs, hints), built from units/src/
├── scripts/
│   ├── units/ # Builds and checks docs/units/
│   ├── check-tokens.mjs # Checks that styles use only the design tokens
│   └── verify.sh # Local build and test verification script
├── shared/ # Rules, limits and message formats used by both the client and the server
├── client/ # Browser Application (React + Vite + Tailwind)
│   ├── src/
│   │   ├── core/ # Workspace, rooms and running code
│   │   │   ├── CodeWorkspace.jsx # In-browser IDE (Monaco Editor) for multi-language coding
│   │   │   ├── QuestionPanel.jsx # The question, its input, output and examples
│   │   │   ├── PeerDiffViewer.jsx # Side-by-side post-submission code comparison (Monaco diff editor)
│   │   │   ├── RoomLobby.jsx # Solo session launcher and join-code entry
│   │   │   ├── OwnerControls.jsx # Host controls, including submitting for everyone
│   │   │   ├── documentWorker.js, reader/ # Read the host's files (PDF, photos, code and more) in the host's own browser
│   │   │   ├── browserRunner.js # Runs Python and JavaScript in the student's own browser
│   │   │   ├── draftArchive.js # Private drafts, kept only in this browser
│   │   │   └── wsClient.js # WebSocket client with reconnection and backoff logic
│   │   ├── features/ # Panels and dialogs
│   │   │   ├── UnitPicker.jsx # Unit and programming language selector
│   │   │   ├── ParticipantRoster.jsx # Live count and names of everyone in the room
│   │   │   ├── RemoveParticipants.jsx # Lets the host remove people from the room
│   │   │   ├── RoomSettings.jsx # Difficulty, unit, timer and hints for the room
│   │   │   ├── QrJoinModal.jsx # Join link, room code and scannable QR code
│   │   │   ├── FeedbackPanel.jsx # Displays three-level diagnostic feedback (no points)
│   │   │   ├── LanguageChoice.jsx # Asks which language to answer in, for code nobody can type here
│   │   │   └── StudyUpload.jsx, MaterialReview.jsx, PackEditor.jsx # The host's own study material
│   │   ├── styles/
│   │   │   └── theme.css # Visual styling
│   │   └── App.jsx # Application shell integrating core and feature modules
│   └── package.json
├── server/ # Backend Services (Node.js)
│   ├── src/
│   │   ├── index.js # HTTP and WebSocket server entrypoint
│   │   ├── config.js # Reads and checks the settings
│   │   ├── roomGateway.js # Join-code room management, heartbeats, removal and force-submit broadcasts
│   │   ├── sessionEngine.js # Session rules: questions, timer and hints
│   │   ├── codeRunner.js # Client for an optional hosted sandbox (Judge0-compatible)
│   │   ├── feedbackEngine.js # Three-stage pipeline: diagnosis, concept retrieval, feedback
│   │   ├── submissionStore.js # Tracks submissions, diagnostic summaries, and peer review access
│   │   └── materials/ # Checks the host's own study material and prepares questions from it
│   └── package.json
└── tests/ # Contract tests, browser tests and test data
```
