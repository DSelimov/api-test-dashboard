import { NextRequest } from 'next/server';
import { spawn, exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import { SPECS_DIR, REPORTS_DIR, SCHEMATHESIS_PATH, API_BASE_URL, PROJECT_CWD } from '@/config/paths';

const execAsync = promisify(exec);

export async function POST(request: NextRequest) {
  const { spec, maxExamples = 20 } = await request.json();

  if (!spec) {
    return new Response(JSON.stringify({ error: 'Spec name is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const specPath = path.join(SPECS_DIR, `${spec}.json`);
  const xmlReportPath = path.join(REPORTS_DIR, `schemathesis-${spec}.xml`);
  const htmlReportPath = path.join(REPORTS_DIR, `schemathesis-${spec}.html`);

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'status', message: 'Starting Schemathesis contract tests...', phase: 'init' })}\n\n`));

      const process = spawn(SCHEMATHESIS_PATH, [
        'run', specPath,
        '--url', API_BASE_URL,
        `--max-examples=${maxExamples}`,
        `--report-junit-path=${xmlReportPath}`,
      ], {
        cwd: PROJECT_CWD,
      });

      let output = '';
      let currentPhase = 'init';
      let summary = { passed: 0, failed: 0, total: 0 };
      let failures: { endpoint: string; issue: string; details: string }[] = [];
      let currentFailure: { endpoint: string; issue: string; details: string } | null = null;

      process.stdout.on('data', (data) => {
        const text = data.toString();
        output += text;

        const lines = text.split('\n');
        lines.forEach((line: string) => {
          if (!line.trim()) return;

          // Detect phase changes
          if (line.includes('Examples')) {
            currentPhase = 'examples';
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'phase', phase: 'examples', message: 'Running example tests...' })}\n\n`));
          } else if (line.includes('Coverage')) {
            currentPhase = 'coverage';
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'phase', phase: 'coverage', message: 'Running coverage tests...' })}\n\n`));
          } else if (line.includes('Fuzzing')) {
            currentPhase = 'fuzzing';
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'phase', phase: 'fuzzing', message: 'Running fuzz tests...' })}\n\n`));
          } else if (line.includes('Stateful')) {
            currentPhase = 'stateful';
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'phase', phase: 'stateful', message: 'Running stateful tests...' })}\n\n`));
          }

          // Parse failures
          if (line.match(/^_+\s+(GET|POST|PUT|DELETE|PATCH)/)) {
            if (currentFailure) failures.push(currentFailure);
            const endpointMatch = line.match(/(GET|POST|PUT|DELETE|PATCH)\s+(.+?)\s*_*$/);
            currentFailure = {
              endpoint: endpointMatch ? `${endpointMatch[1]} ${endpointMatch[2]}` : line,
              issue: '',
              details: '',
            };
          } else if (currentFailure && line.includes('- ')) {
            currentFailure.issue = line.replace(/^-\s*/, '').trim();
          } else if (currentFailure && line.includes('Reproduce with:')) {
            // Next line will be the curl command
          } else if (currentFailure && line.trim().startsWith('curl')) {
            currentFailure.details = line.trim();
          }

          // Count passed/failed
          const passedMatch = line.match(/(\d+)\s+passed/);
          const failedMatch = line.match(/(\d+)\s+failed/);
          if (passedMatch) summary.passed = parseInt(passedMatch[1]);
          if (failedMatch) summary.failed = parseInt(failedMatch[1]);

          // Determine line type for styling
          let lineType = 'normal';
          if (line.includes('✅') || line.includes('passed')) lineType = 'success';
          else if (line.includes('❌') || line.includes('failed') || line.includes('error')) lineType = 'error';
          else if (line.includes('⚠') || line.includes('warning')) lineType = 'warning';
          else if (line.includes('⏭')) lineType = 'skipped';

          controller.enqueue(encoder.encode(`data: ${JSON.stringify({
            type: 'output',
            line,
            lineType,
            phase: currentPhase
          })}\n\n`));
        });
      });

      process.stderr.on('data', (data) => {
        const text = data.toString();
        output += text;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'output', line: text, lineType: 'error' })}\n\n`));
      });

      process.on('close', async (code) => {
        if (currentFailure) failures.push(currentFailure);
        summary.total = summary.passed + summary.failed;

        // Convert XML to HTML
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'status', message: 'Generating HTML report...' })}\n\n`));

        try {
          await execAsync(`npx xunit-viewer --results="${xmlReportPath}" --output="${htmlReportPath}"`, {
            timeout: 30000,
            cwd: PROJECT_CWD,
          });
        } catch {
          // HTML conversion failed, continue anyway
        }

        controller.enqueue(encoder.encode(`data: ${JSON.stringify({
          type: 'complete',
          success: code === 0,
          summary,
          failures: failures.filter(f => f.endpoint),
          reportUrl: `/api/report?file=schemathesis-${spec}.html`,
          xmlReportUrl: `/api/report?file=schemathesis-${spec}.xml`,
        })}\n\n`));

        controller.close();
      });

      process.on('error', (err) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`));
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}
