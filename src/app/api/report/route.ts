import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import path from 'path';
import { REPORTS_DIR } from '@/config/paths';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const file = searchParams.get('file');

    if (!file) {
      return NextResponse.json({ error: 'File parameter is required' }, { status: 400 });
    }

    // Security: only allow specific file extensions and no path traversal
    if (file.includes('..') || (!file.endsWith('.html') && !file.endsWith('.xml'))) {
      return NextResponse.json({ error: 'Invalid file' }, { status: 400 });
    }

    const filePath = path.join(REPORTS_DIR, file);
    const content = await readFile(filePath, 'utf-8');

    const contentType = file.endsWith('.html') ? 'text/html' : 'application/xml';

    return new NextResponse(content, {
      headers: {
        'Content-Type': contentType,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: 'Report not found', details: String(error) },
      { status: 404 }
    );
  }
}
