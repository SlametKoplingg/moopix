// main.ts - `node main.ts` serves moopix on http://localhost:5173.
//
// Flags:
//   --dossier   also write dossier.json from game/ and screenshots/
// Env:
//   PORT        port to bind (default 5173)
//   HOST        interface to bind (default 127.0.0.1)
//   MAKEFUN_OUTPUT_DIR
//               grader mode: write the dossier there and exit, without serving

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.ts';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));

const dossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const outputDir = process.env.MAKEFUN_OUTPUT_DIR;

if (outputDir) {
  // Grader mode: build the dossier, write it to the output directory, exit.
  try {
    const { buildDossier } = await import('./vendor/makefun-game.ts');
    const bytes = buildDossier(ROOT, dossierCaps);
    const target = resolve(outputDir, 'dossier.json');
    writeFileSync(target, bytes);
    console.log(`dossier.json written to ${target} (${bytes.byteLength} bytes)`);
  } catch (err) {
    console.error(`dossier: ${(err as Error).message}`);
    process.exit(1);
  }
} else {
  const port = Number(process.env.PORT ?? 5173);
  const host = process.env.HOST ?? '127.0.0.1';

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`main: PORT must be a port number, not ${process.env.PORT}`);
    process.exit(1);
  }

  const running = await startServer({ port, host, root: ROOT, quiet: false });

  console.log('');
  console.log('  moopix');
  console.log(`  http://${host}:${running.port}`);
  console.log('  ctrl-c to stop');
  console.log('');

  if (process.argv.includes('--dossier')) {
    try {
      const { buildDossier } = await import('./vendor/makefun-game.ts');
      const bytes = buildDossier(ROOT, dossierCaps);
      writeFileSync(resolve(ROOT, 'dossier.json'), bytes);
      console.log(`dossier.json written (${bytes.byteLength} bytes)`);
    } catch (err) {
      console.error(`dossier: ${(err as Error).message}`);
    }
  }

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`\n${signal}: closing server`);
    try {
      await running.close();
    } catch (err) {
      console.error((err as Error).message);
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
