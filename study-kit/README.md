# CodeStudy Room · live study module

## Add to the existing Claude project

Copy the two folders at the ZIP root, .claude and study-kit, into code-study-room. Keep the existing .claude folder and add only the new rules/study-expansion.md file to it. No existing project file needs to be replaced. Restart Claude Code in the repo and run `/project-plan`. Check that the read-only plan includes all 33 units, immediate live difficulty replacement and custom study review before approving it. If a build is already underway, ask the orchestrator to read .claude/rules/study-expansion.md and study-kit/docs/integration.md and plan the incremental work without discarding prior changes.

The kit runs separately for local evaluation. It is not the full React and Monaco application. The integration checklist covers the remaining work on the user's actual branches. Do not expose this preview as a public upload service.

## Run the standalone preview on Windows

Use Node 22.15+ or 24, npm and Python 3.12. In VS Code's PowerShell terminal, starting in the repo root, run the following commands. An existing Python installation can replace the py launcher.

```powershell
cd study-kit
npm install
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:STUDY_PYTHON = (Resolve-Path .\.venv\Scripts\python.exe).Path
npm start
```

Open http://127.0.0.1:4177 in a normal window and a private window. Start a room in the first, then join by code in the second. A one-person room works for solo practice. The preview binds to loopback. Other devices need the integrated server and a reachable HTTPS origin. Never share a loopback URL expecting another computer to join.

On macOS/Linux use python3 -m venv .venv and .venv/bin/python -m pip install -r requirements.txt. Run STUDY_PYTHON="$PWD/.venv/bin/python" npm start after npm install. For English OCR install Tesseract with eng language data on the host and place tesseract on PATH. The importer displays a warning if unavailable.

## Try it

1. Choose a course, choose Loops and share the unit. Type something in the student editor. Switch to Challenge as host. Both windows should show a new prompt immediately. Copy the previous draft back only if desired.
2. Open Custom study. Paste the following text, then extract and compare the suggested correction with its original.

```text
1. Complete the following function without using sum().
def total(values)
    return 0
```

3. The suggested colon restores syntax. It intentionally leaves the unfinished logic for the learner. Review the concept selection and restrictions, choose the original difficulty and prepare four prompts. Edit mismatched alternatives before you confirm and share. Only approved task text, shared restrictions and approved hints are public.
4. Use Session options to select an activity, time limit, question count and ordering. The timer is informative. Changing difficulty keeps the current queue position and deadline. Changing session options restarts the configured session count and timer. Use Next question to advance. Targeted review uses manual review requests and failed checked examples. A topic summary appears to the host only for at least three requests among four active participants.
5. Clear private sources after preparation. Delete published sets separately. The local demo expires rooms after four hours or when the process stops. Drafts are kept in browser session storage until the tab session ends. Use a private window on shared computers.

## What's available locally

- 33 curriculum units, 132 distinct task seeds, six language selections, four difficulty levels, activity instructions, hint controls, exam timing, session navigation, independent drafts, room presence and reconnection.
- Each approved custom set has four distinct prompts. Local Hybrid keeps one source prompt and proposes three related curriculum tasks from the chosen unit. These are broad topic matches. Check that they teach the same specific concept and obey restrictions. Recreate starts from curriculum tasks. Preserve leaves the other levels blank for your own material. No model is needed for this workflow.
- Up to eight inputs per batch, 8 MiB each. PDFs or slides up to 12 pages, DOCX, PNG, JPEG, WebP, UTF-8 text, Markdown, pasted text and source files. Long text pages are capped at 18,000 characters. PyMuPDF handles PDF text blocks and previews. Tesseract handles images and scanned pages. Office import is text oriented. Complex page layouts, tables, images within Office files and handwriting need manual checks. Scanned answer keys and incomplete questions may evade detection.
- Automatic local syntax suggestions cover a missing Python block colon when the candidate parses. A person must decide whether the fix preserves intent. The optional AI check supports additional languages. It is not proof of correctness.
- The standalone client uses a plain text editor. The standard bank and manually reviewed packs are practice prompts, without automatic grading. The preview does not implement Monaco peer diff, forced submission, QR or the complete course knowledge base. Use docs/integration.md for these items. Six languages are selectable. Executing code requires a compatible configured runner.

## Optional hosted services

Set environment variables on the server process only before startup. The preview does not read .env files. Never paste secrets into chat, prompts, client code or Git.

| Variable | Purpose |
| --- | --- |
| ANTHROPIC_API_KEY | Claude Messages API credential for optional review or generation |
| STUDY_MODEL | An available vision-capable Claude model ID |
| JUDGE0_URL | Trusted Judge0-compatible base URL without /submissions |
| JUDGE0_IDS | JSON object mapping display names to numeric IDs from your own runner |
| JUDGE0_TOKEN | Optional X-Auth-Token for compatible Judge0 instances |
| STUDY_PYTHON | Absolute path to the Python environment with dependencies |

The preview uses Python, Java, C++, C, JavaScript and C# as exact display names. Use the language IDs supplied by the specific sandbox. No local execution of uploaded programs. Use an isolated Judge0 service with outbound networking disabled and resource limits enforced. The adapter expects base64 submission and asynchronous polling. No hosted service was used in the included tests.

AI review and generation ask before transmitting the selected text, restrictions and first page preview. The page may include unrelated information. Redact sensitive details or use local mode. External providers may charge and apply their own retention terms. Generation prepares four new tasks, performs a second model review and checks private reference output against hidden examples in the chosen reference language. Generated code and cases go to Judge0. A learner's draft goes to Judge0 only on an explicit check. Failed validation blocks the generated set. Editing a verified set removes the verified status. Model review cannot guarantee semantic accuracy.

## Tests

From study-kit run `npm test` and `.\.venv\Scripts\python.exe -m unittest discover -s tests -v` on Windows, or `.venv/bin/python -m unittest discover -s tests -v` on macOS/Linux. Set STUDY_PYTHON first. The JS tests exercise actual loopback WebSockets, two simulated client controllers and mock provider responses. They do not exercise a rendered browser or live AI credentials.

## Deployment boundary

Keep this developer preview local with trusted files. It uses in-memory identity and room data. It lacks the production account, cost, upload isolation and abuse controls required for public access. Do not enable paid services on an untrusted network. Before redistribution, review the licensing terms of the included dependency choices, particularly PyMuPDF.
