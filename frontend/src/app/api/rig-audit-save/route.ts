import { NextRequest, NextResponse } from 'next/server';
import { mkdir, writeFile } from 'fs/promises';
import path from 'path';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      filename?: string;
      dataUrl?: string;
      json?: unknown;
    };
    const filename = (body.filename || '').replace(/[^a-zA-Z0-9._-]/g, '');
    if (!filename) {
      return NextResponse.json({ error: 'invalid filename' }, { status: 400 });
    }
    const dir = path.join(process.cwd(), '.audit-shots');
    await mkdir(dir, { recursive: true });
    const target = path.join(dir, filename);

    if (body.dataUrl) {
      const base64 = body.dataUrl.replace(/^data:image\/\w+;base64,/, '');
      await writeFile(target, Buffer.from(base64, 'base64'));
    } else if (body.json !== undefined) {
      await writeFile(target, JSON.stringify(body.json, null, 2), 'utf8');
    } else {
      return NextResponse.json({ error: 'missing payload' }, { status: 400 });
    }
    return NextResponse.json({ ok: true, path: target });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
