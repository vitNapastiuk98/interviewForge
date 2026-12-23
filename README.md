# CareerForge

CareerForge is a local career workspace for frontend and JavaScript engineers: interview practice, remote job search with saved-search autopilot, tailored CVs, and cover letters. React and CodeMirror run in the browser, NestJS talks to Ollama, and SQLite stores your work. No account, cloud editor, or API key is needed.

## Start locally

Install Node.js 20.19 or later, pnpm 10, and [Ollama](https://ollama.com/download). Start Ollama if it is not already running:

```sh
ollama serve
```

In another terminal, download a model once, then build and start CareerForge:

```sh
ollama pull qwen3.5:9b
pnpm install --frozen-lockfile
pnpm seed
pnpm build
pnpm start
```

Open `http://localhost:3000`. After setup and the first model download, practice can run offline. If port 3000 is in use, run `PORT=3001 pnpm start` instead and open that port. For development, `pnpm dev` starts Vite at `http://localhost:5173` with an API proxy.

`pnpm seed` adds eight default topics, their subtopics, and two sample questions. It is safe to run again; it does not overwrite existing edits or restore archived topics.

## Practice flows

| Page | What to do |
| --- | --- |
| Dashboard | See topic mastery, scores, and filtered attempt and session history. |
| Generate | Pick a topic, subtopics, difficulty, and question type. Reveal the stored answer, take hints, or submit your answer for rubric-based feedback. |
| Coding practice | Pick JavaScript, DOM, or React. Edit in the bundled CodeMirror editor, run code and hidden tests, then request a review with line comments. |
| System design | Pick or generate a scenario. Submit Markdown and fenced Mermaid diagrams, then iterate on structured feedback. |
| Mock interview | Choose 15, 30, or 60 minutes, set weights, take hints or skip questions, and open the saved report. |
| Jobs | Search locally gathered remote jobs by skill, remote-only scope, work-from eligibility (Italy, Europe, EU, worldwide), source, and recency. Find new jobs pulls public feeds; saved searches can run on autopilot. Track jobs and prepare tailored cover letters and CV drafts. |
| Applications | Upload CV and supporting files with a job link, generate a tailored cover letter, edit the draft, then accept it. Accepted versions and your revision notes teach future letters. |
| CV builder | Upload files and a job link, generate a tailored Markdown CV, review and edit it, accept it to teach future CVs, and download it as Markdown or PDF. PDF export runs entirely in code with three styles: Classic, Modern, and Compact. |
| Review | Revisit weak questions first. Scores of 7 or higher advance the review interval. |
| Settings | Check Ollama, choose installed models, set defaults, manage topics, and edit or reset templates. |

### Search jobs and run application autopilot

Open **Jobs** to search jobs already gathered into local SQLite. Defaults target remote roles that allow work from Italy: type a skill such as `Angular`, keep **Remote only** and **Work from Italy**, and press **Search**. **Find new jobs** gathers listings from Jobicy, Remote OK, Working Nomads, and Remotive; each result links back to the original source. Remote eligibility uses the location stated by the listing; choose **Anywhere** to include jobs without location details. Other boards can be added behind the source adapter.

Saved searches store the current filters. With **Run this search on autopilot** enabled, CareerForge re-runs the search on the chosen cadence while the server process is running; **Run now** refreshes immediately. Set `CAREERFORGE_AUTOPILOT_INTERVAL_MS=0` to disable the background check loop.

From a job detail, **Track job** adds it to the application pipeline, **Prepare cover letter** and **Tailor CV** create linked drafts using files from your latest CV builder or Applications entry and run through the normal background generation jobs, and **Open original job page** is where you submit an application yourself. Accepting a linked draft marks the pipeline item **Ready to apply**. CareerForge never auto-submits applications.

### Watch model activity and background jobs

- Select **Model activity** in the sidebar to open a live terminal that works on every page. It shows each local model request (model, URL, prompt size), streamed raw tokens, repair retries, and completion or error timing.
- Cover-letter and CV generation run as background jobs: starting one returns a job id, the job keeps running if you close or reload the page, and reopening the card reattaches to its live log. Each card also has a **Cancel generation** button and a **Model activity** log for the last run.
- There is no fixed total model timeout. A request waits up to 10 minutes for first output (`OLLAMA_FIRST_BYTE_TIMEOUT_MS`) and fails only after 3 minutes without any output (`OLLAMA_IDLE_TIMEOUT_MS`). Override either environment variable in milliseconds if needed.

### Prepare for a Sipwise frontend interview

In **Mock interview**, enter `Sipwise` as the company and `Frontend Developer` as the role. Paste the job description or notes under **Company info**. To practice situational questions, choose a text-based PDF under **CV PDF** and leave **Ask situational questions about my CV** checked. CareerForge uses the supplied context for question generation; it does not look up the company or verify claims in a CV.

The PDF itself stays in the browser. Extracted text is saved with the mock session and sent to the local model. Scanned and password-protected PDFs are not supported; export a text-based PDF without password protection. Avoid including details you do not want stored in SQLite or local model request logs.

### Change models and settings

Pull a different model with `ollama pull <model>`. In **Settings → Connection**, save your loopback Ollama URL, then select **Test connection** and choose an installed model. Save again to apply the model selection. For slower machines, use a smaller installed model or the 16,384-token context.

| Section | Options |
| --- | --- |
| Connection | Ollama loopback URL and model name. Default: `http://localhost:11434`, `qwen3.5:9b`. |
| Model parameters | Temperature, context window, optional seed, and system instructions. |
| Topics | Add, rename, adjust weights, or archive topics and subtopics. History retains its topic context. |
| Practice defaults | Difficulty mix, timer, hints, and points per hint. |
| Prompt templates | Editable templates with required substitution slots and a reset action. |

## Local storage and limits

- SQLite and raw model request/response logs live in `data/` at the repository root; set `CAREERFORGE_DATA_DIR` (or `DATA_DIR`) to choose another directory. The database file is `careerforge.sqlite`; an existing `interviewforge.sqlite` is renamed automatically on startup. Logs may contain answers, code, company notes, extracted CV text, and fetched job descriptions. Back up this directory only to a location you trust.
- Job search stays local after gathering. **Find new jobs** and autopilot runs fetch public job-board feeds over the network, and reading a job link fetches that public page; no CV or candidate files are sent to job boards. Respect each board's terms and source links; do not use the app to scrape LinkedIn or auto-submit applications.
- Background job history and the live model activity buffer are kept in server memory. Page reloads reattach to running jobs; restarting the server clears job history and stops in-flight generations.
- The app binds to loopback. The browser uses the app's own API, never Ollama directly. Do not expose this local instance through a public reverse proxy.
- Requests explicitly select Ollama's local model source. Use an Ollama release that supports the `:local` source suffix. For defense in depth, disable cloud features in your Ollama configuration or start it with `OLLAMA_NO_CLOUD=1 ollama serve`.
- JavaScript runs in an isolated browser worker with a 3-second run limit. DOM and React run in a hidden sandboxed iframe with a real browser document. Iframe removal is best-effort: a synchronous loop can block the tab. Use practice code you trust. Hidden tests run locally and are not shown in the editor, but their code is delivered to the browser.
- Feedback comes from the configured model. Check its explanations against the saved reference answers.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm test:integration
pnpm exec playwright install chromium
pnpm test:e2e
```

`pnpm test` includes a real Ollama generation round trip. If Ollama is unavailable, explicitly opt out with `SKIP_OLLAMA_SMOKE=1 pnpm test`. Set `OLLAMA_SMOKE_MODEL` to test a different installed model. Browser tests use an isolated, deterministic local fixture, not your Ollama or SQLite data. Set `PLAYWRIGHT_CHROME=1` to use installed Google Chrome.

## Screenshots

Screenshots use synthetic local fixture data.

| Dashboard | Generate |
| --- | --- |
| ![Dashboard with topic mastery](docs/screenshots/dashboard.png) | ![Generated question and answer evaluation](docs/screenshots/generate.png) |
| **Coding practice** | **Settings** |
| ![CodeMirror editor and worker test results](docs/screenshots/practice.png) | ![Ollama and practice settings](docs/screenshots/settings.png) |
