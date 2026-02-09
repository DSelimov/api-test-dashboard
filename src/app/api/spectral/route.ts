import { NextRequest } from 'next/server';
import { spawn } from 'child_process';
import path from 'path';
import { SPECS_DIR, REPORTS_DIR, PROJECT_CWD } from '@/config/paths';

export async function POST(request: NextRequest) {
  const { spec } = await request.json();

  if (!spec) {
    return new Response(JSON.stringify({ error: 'Spec name is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const specPath = path.join(SPECS_DIR, `${spec}.json`);
  const reportPath = path.join(REPORTS_DIR, `spectral-${spec}.html`);

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      // Send initial status
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'status', message: 'Starting Spectral linting...' })}\n\n`));

      // Run Spectral with HTML output first
      const htmlProcess = spawn('npx', ['spectral', 'lint', specPath, '--format', 'html', '--output', reportPath], {
        cwd: PROJECT_CWD,
        shell: true,
      });

      htmlProcess.on('close', () => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'status', message: 'HTML report generated, running JSON analysis...' })}\n\n`));

        // Now run with stylish output for live display
        const process = spawn('npx', ['spectral', 'lint', specPath, '--format', 'stylish'], {
          cwd: PROJECT_CWD,
          shell: true,
        });

        let output = '';
        let summary = { errors: 0, warnings: 0, info: 0, hints: 0 };

        process.stdout.on('data', (data) => {
          const text = data.toString();
          output += text;

          // Parse and send each line
          const lines = text.split('\n');
          lines.forEach((line: string) => {
            if (line.trim()) {
              // Count issues - only count actual issue lines (contain line:col pattern)
              // Skip success messages like "No results with a severity of 'error' found!"
              const isIssueLine = /^\s*\d+:\d+/.test(line) || /\s+\d+:\d+\s+/.test(line);
              if (isIssueLine) {
                if (line.includes('error')) summary.errors++;
                else if (line.includes('warning')) summary.warnings++;
                else if (line.includes('info')) summary.info++;
                else if (line.includes('hint')) summary.hints++;
              }

              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'output', line })}\n\n`));
            }
          });
        });

        process.stderr.on('data', (data) => {
          const text = data.toString();
          output += text;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'output', line: text, isError: true })}\n\n`));
        });

        process.on('close', (code) => {
          // Parse final summary from output
          const summaryMatch = output.match(/(\d+)\s+problems?\s+\((\d+)\s+errors?,\s+(\d+)\s+warnings?,\s+(\d+)\s+infos?,\s+(\d+)\s+hints?\)/);
          if (summaryMatch) {
            summary = {
              errors: parseInt(summaryMatch[2]),
              warnings: parseInt(summaryMatch[3]),
              info: parseInt(summaryMatch[4]),
              hints: parseInt(summaryMatch[5]),
            };
          }

          controller.enqueue(encoder.encode(`data: ${JSON.stringify({
            type: 'complete',
            success: code === 0,
            summary,
            reportUrl: `/api/report?file=spectral-${spec}.html`,
          })}\n\n`));

          controller.close();
        });

        process.on('error', (err) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`));
          controller.close();
        });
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
