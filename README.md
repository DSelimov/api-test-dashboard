# API Test Dashboard

A local web dashboard for running OpenAPI linting and contract tests against your API specs. Built with Next.js, it provides a single interface to run [Spectral](https://github.com/stoplightio/spectral) and [Schemathesis](https://github.com/schemathesis/schemathesis) tests with real-time streaming output and HTML report viewing.

## What it does

- **Spectral** -- Lints your OpenAPI specification files against best practices and rules. Reports errors, warnings, info, and hints about your spec quality (naming conventions, missing descriptions, schema issues, etc.).
- **Schemathesis** -- Runs property-based contract tests against a live API using your OpenAPI spec. Generates random test data, hits all endpoints, and detects response validation errors, edge cases, and crashes. Runs through four phases: Examples, Coverage, Fuzzing, and Stateful testing.

Test results stream in real-time, are persisted in the browser across sessions, and HTML reports can be viewed directly in the dashboard.

## Prerequisites

- **Node.js** (v18+)
- **Spectral** -- Installed via `npx` automatically, no manual install needed.
- **Schemathesis** -- A Python CLI tool, must be installed separately:
  ```bash
  pip install schemathesis
  ```
- **OpenAPI spec files** -- Your `.json` OpenAPI specs in a local directory.
- **A running API** -- Schemathesis tests require a live API to test against.

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create your local environment file:

   ```bash
   cp .env.example .env.local
   ```

3. Edit `.env.local` with your own paths:

   ```env
   # Directory containing your OpenAPI .json spec files
   SPECS_DIR=/path/to/your/project/specs

   # Directory where test reports (HTML, XML) will be written
   REPORTS_DIR=/path/to/your/project/test-reports

   # Path to the schemathesis binary
   SCHEMATHESIS_PATH=/path/to/schemathesis

   # Base URL of the API to test against (used by schemathesis)
   API_BASE_URL=http://localhost/api.php

   # Working directory for running test commands
   PROJECT_CWD=/path/to/your/project
   ```

   To find where `schemathesis` is installed:
   ```bash
   which schemathesis
   ```

4. Make sure the `REPORTS_DIR` directory exists:

   ```bash
   mkdir -p /path/to/your/project/test-reports
   ```

## Running

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Select a spec from the dropdown, then click **Spectral** or **Schemathesis** to run tests.

## Environment variables

| Variable | Description | Required |
|---|---|---|
| `SPECS_DIR` | Path to directory containing OpenAPI `.json` spec files | Yes |
| `REPORTS_DIR` | Path to directory where test reports are saved | Yes |
| `SCHEMATHESIS_PATH` | Absolute path to the `schemathesis` binary | Yes (for schemathesis tests) |
| `API_BASE_URL` | Base URL of the live API to test | Yes (for schemathesis tests) |
| `PROJECT_CWD` | Working directory used when spawning test processes | Yes |

> `.env.local` is gitignored. The `.env.example` file is committed as a template for other developers.
