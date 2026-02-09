import { NextRequest } from 'next/server';
import { spawn, execSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { SPECS_DIR, OASDIFF_PATH, PROJECT_CWD } from '@/config/paths';

export async function POST(request: NextRequest) {
  const { spec } = await request.json();

  if (!spec) {
    return new Response(JSON.stringify({ error: 'Spec name is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const specPath = path.join(SPECS_DIR, `${spec}.json`);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      const send = (data: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };

      send({ type: 'status', message: 'Fetching baseline from origin/develop...' });

      // Get baseline spec from origin/develop
      let baselinePath: string;
      try {
        const baseline = execSync(`git show origin/develop:specs/${spec}.json`, {
          cwd: PROJECT_CWD,
          encoding: 'utf-8',
          maxBuffer: 10 * 1024 * 1024,
        });

        baselinePath = path.join(os.tmpdir(), `oasdiff-baseline-${spec}-${Date.now()}.json`);
        fs.writeFileSync(baselinePath, baseline);
      } catch (err) {
        send({
          type: 'output',
          line: `Could not fetch baseline: specs/${spec}.json not found on origin/develop`,
          lineType: 'warning',
        });
        send({
          type: 'complete',
          success: true,
          summary: { errors: 0, warnings: 0, info: 0 },
        });
        controller.close();
        return;
      }

      send({ type: 'status', message: 'Running oasdiff breaking change detection...' });

      const process = spawn(OASDIFF_PATH, ['breaking', baselinePath, specPath, '--color', 'never'], {
        cwd: PROJECT_CWD,
      });

      let output = '';
      let summary = { errors: 0, warnings: 0, info: 0 };

      process.stdout.on('data', (data) => {
        const text = data.toString();
        output += text;

        const lines = text.split('\n');
        lines.forEach((line: string) => {
          if (line.trim()) {
            let lineType: string = 'normal';
            if (line.startsWith('error')) {
              summary.errors++;
              lineType = 'error';
            } else if (line.startsWith('warning')) {
              summary.warnings++;
              lineType = 'warning';
            } else if (line.startsWith('info')) {
              summary.info++;
              lineType = 'normal';
            }

            send({ type: 'output', line, lineType });
          }
        });
      });

      process.stderr.on('data', (data) => {
        const text = data.toString();
        output += text;
        send({ type: 'output', line: text, lineType: 'error' });
      });

      process.on('close', (code) => {
        // Clean up temp file
        try {
          fs.unlinkSync(baselinePath);
        } catch {
          // ignore cleanup errors
        }

        // oasdiff exits with 1 when breaking changes found
        const hasBreakingChanges = code === 1;

        send({
          type: 'complete',
          success: !hasBreakingChanges && code !== 2,
          summary,
        });

        controller.close();
      });

      process.on('error', (err) => {
        // Clean up temp file
        try {
          fs.unlinkSync(baselinePath);
        } catch {
          // ignore cleanup errors
        }

        send({ type: 'error', message: err.message });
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
