// TUMBLEYARD hand-in: copies the static game and its screenshots into the
// grader's output folder and asks the vendored make.fun library to summarise
// the whole thing as dossier.json. Node 22, standard library only.
//
// Run it locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Inside the grader the output folder is /output.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

// Where this file lives is the repo root; game/ and screenshots/ sit next to it.
const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's limits for a game entry (see the kit's reference/gate.json):
// at most 4 screenshots of 256 KiB each, at most 993 files / 48 MiB of game
// files in total, no game path longer than 1000 bytes, dossier text capped.
const dossierCaps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(source: string, target: string, label: string): void {
  if (!existsSync(source)) {
    throw new Error(`cannot hand in the entry: ${label} folder is missing at ${source}`);
  }
  if (!statSync(source).isDirectory()) {
    throw new Error(`cannot hand in the entry: ${label} at ${source} is not a directory`);
  }
  mkdirSync(target, { recursive: true });
  cpSync(source, target, { recursive: true });
}

// Fail fast with a plain message when the game folder itself is absent or
// is not a folder — the copy below would otherwise die with a cryptic error.
function assertGamePresent(): void {
  const gameDir = join(repoRoot, 'game');
  if (!existsSync(gameDir)) {
    throw new Error(`cannot hand in the entry: game/ folder is missing at ${gameDir}`);
  }
  if (!statSync(gameDir).isDirectory()) {
    throw new Error(`cannot hand in the entry: game/ at ${gameDir} is not a directory`);
  }
  if (!existsSync(join(gameDir, 'index.html'))) {
    throw new Error(`cannot hand in the entry: game/index.html is missing under ${gameDir}`);
  }
}

// Total bytes of every regular file under a folder, for the success line.
function treeBytes(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    total += entry.isDirectory() ? treeBytes(full) : statSync(full).size;
  }
  return total;
}

function handIn(): void {
  assertGamePresent();
  mkdirSync(outputDir, { recursive: true });

  // The game itself, then the screenshots that show it in action.
  copyTree(join(repoRoot, 'game'), join(outputDir, 'game'), 'game');
  const shots = join(repoRoot, 'screenshots');
  if (existsSync(shots)) {
    copyTree(shots, join(outputDir, 'screenshots'), 'screenshots');
  }

  // The library reads the copied folders and returns the dossier text.
  let dossierText: string;
  try {
    dossierText = buildDossier(outputDir, dossierCaps);
  } catch (err) {
    if (err instanceof DossierError) {
      const extra =
        err && typeof err === 'object'
          ? JSON.stringify(err, Object.getOwnPropertyNames(err))
          : '';
      console.error(`dossier refused: ${err.message}${extra ? ` (${extra})` : ''}`);
      process.exit(1);
    }
    throw err;
  }

  const dossierPath = join(outputDir, 'dossier.json');
  writeFileSync(dossierPath, dossierText);
  const bytes = statSync(dossierPath).size;
  const copied = treeBytes(join(outputDir, 'game')) + (existsSync(join(outputDir, 'screenshots')) ? treeBytes(join(outputDir, 'screenshots')) : 0);
  console.log(`handed in to ${outputDir}: dossier.json is ${bytes} bytes, ${copied} bytes of game and screenshots copied`);
}

handIn();
