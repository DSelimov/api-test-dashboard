import { NextResponse } from 'next/server';
import { readdir } from 'fs/promises';
import path from 'path';
import { SPECS_DIR } from '@/config/paths';

export async function GET() {
  try {
    const files = await readdir(SPECS_DIR);
    const specs = files
      .filter(f => f.endsWith('.json'))
      .map(f => ({
        name: f.replace('.json', ''),
        file: f,
        path: path.join(SPECS_DIR, f)
      }));

    return NextResponse.json({ specs });
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to list specs', details: String(error) },
      { status: 500 }
    );
  }
}
