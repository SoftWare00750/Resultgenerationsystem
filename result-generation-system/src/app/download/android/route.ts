import { createReadStream } from "fs";
import { stat } from "fs/promises";
import path from "path";
import { Readable } from "stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The APK can live in either place (checked in this order):
//   <project>/public/RGS 1.01.apk   (recommended)
//   <project>/RGS 1.01.apk          (web application root)
const APK_NAME = "RGS 1.02.apk";
const CANDIDATES = [
  path.join(process.cwd(), "public", APK_NAME),
  path.join(process.cwd(), APK_NAME),
  path.join(process.cwd(), "public", "RGS-1.02.apk"),
  path.join(process.cwd(), "RGS-1.02.apk"),
];

async function findApk() {
  for (const p of CANDIDATES) {
    try {
      const s = await stat(p);
      if (s.isFile()) return { p, size: s.size };
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function GET() {
  const apk = await findApk();
  if (!apk) {
    return new Response(
      `APK not found on the server. Place "${APK_NAME}" in the public/ folder and redeploy/restart.`,
      { status: 404 }
    );
  }
  const stream = Readable.toWeb(createReadStream(apk.p)) as unknown as ReadableStream;
  return new Response(stream, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": 'attachment; filename="RGS-1.02.apk"',
      "Content-Length": String(apk.size),
      "Cache-Control": "public, max-age=300",
    },
  });
}