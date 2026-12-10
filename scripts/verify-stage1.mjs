import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

const requiredPaths = [
  '.gitignore',
  '.env.example',
  'package.json',
  'tsconfig.base.json',
  'README.md',
  'docs/ARCHITECTURE.md',
  'docs/DATABASE.md',
  'docs/API.md',
  'packages/shared/package.json',
  'packages/shared/tsconfig.json',
  'packages/shared/src/index.ts',
  'apps/web/package.json',
  'apps/web/tsconfig.json',
  'apps/web/.env.example',
  'apps/api/package.json',
  'apps/api/tsconfig.json',
  'apps/api/.env.example',
  'supabase/config.toml',
  'supabase/migrations/.gitkeep',
];

for (const rel of requiredPaths) {
  const fullPath = path.join(root, rel);
  assert.ok(fs.existsSync(fullPath), `Missing expected Stage 1 file: ${rel}`);
}

const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.deepEqual(rootPkg.workspaces, ['apps/*', 'packages/*']);

const supaConfig = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
assert.match(supaConfig, /enable_signup\s*=\s*false/, 'Public signup must be disabled');

console.log(`Stage 1 verification passed (${requiredPaths.length} files checked).`);
