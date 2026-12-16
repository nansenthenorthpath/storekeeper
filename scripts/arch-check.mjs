#!/usr/bin/env node
// Checks feature and module boundaries in TypeScript source trees (React feature folders, NestJS modules).
// Usage: node arch-check.mjs <src-dir> [<src-dir> ...] [--json] [--strict] [--include-tests] [--config <file>]
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const roots = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--config');
if (roots.length === 0) {
  console.error('Usage: node arch-check.mjs <src-dir> [<src-dir> ...] [--json] [--strict] [--include-tests]');
  process.exit(2);
}

const defaults = {
  containers: ['features', 'modules'],
  bucketNames: ['components', 'pages', 'containers', 'views', 'screens', 'widgets'],
  sharedNames: ['shared', 'ui', 'api', 'api-client', 'lib', 'i18n', 'styles', 'theme', 'test', 'hooks', 'utils', 'assets', 'types'],
  infraNames: ['infra', 'prisma', 'redis', 'queue', 'mail', 'realtime', 'database', 'db', 'cache', 'storage'],
  commonNames: ['common', 'config', 'access', 'core'],
  appNames: ['app'],
  appFiles: ['main.ts', 'main.tsx', 'App.tsx', 'app.module.ts', 'worker.ts', 'vite-env.d.ts'],
  allowedRootFiles: ['main.ts', 'main.tsx', 'app.module.ts', 'vite-env.d.ts'],
  flatFolderLimit: 12,
  featureAliases: { auth: ['login', 'register', 'verify', 'password', 'signin', 'signup', 'session'], notifications: ['inbox', 'notification'] },
};
const config = { ...defaults, ...(opt('--config') ? JSON.parse(fs.readFileSync(opt('--config'), 'utf8')) : {}) };
const includeTests = flag('--include-tests');
const isTest = (f) => /\.(spec|test)\.tsx?$/.test(f) || f.split(path.sep).includes('test');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|mts|cts)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function resolveImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec.replace(/\.(js|mjs|cjs)$/, ''));
  const candidates = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')];
  return candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile()) ?? null;
}

const importRe = /(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/g;

function analyse(srcRoot) {
  const root = path.resolve(srcRoot);
  const files = walk(root);
  const kindOfProject = files.some((f) => f.endsWith('.module.ts')) ? 'nest' : 'react';

  function unitOf(file) {
    const rel = path.relative(root, file);
    const parts = rel.split(path.sep);
    if (parts.length === 1) return { name: '(root)', kind: config.appFiles.includes(parts[0]) ? 'app' : 'root', inner: rel };
    const [top] = parts;
    if (config.containers.includes(top) && parts.length > 2)
      return { name: `${top}/${parts[1]}`, kind: 'feature', inner: parts.slice(2).join('/') };
    if (top === 'infra' && parts.length > 2) return { name: `infra/${parts[1]}`, kind: 'infra', inner: parts.slice(2).join('/') };
    if (top === 'shared' && parts.length > 2) return { name: `shared/${parts[1]}`, kind: 'shared', inner: parts.slice(2).join('/') };
    const kind = config.appNames.includes(top)
      ? 'app'
      : config.bucketNames.includes(top)
        ? 'bucket'
      : config.infraNames.includes(top)
        ? 'infra'
        : config.commonNames.includes(top)
          ? 'common'
          : config.sharedNames.includes(top)
            ? 'shared'
            : 'feature';
    return { name: top, kind, inner: parts.slice(1).join('/') };
  }

  const isPublic = (target) => {
    const inner = target.inner.replace(/\.(tsx?|mts|cts)$/, '');
    const leaf = target.name.split('/').pop();
    return inner === 'index' || (kindOfProject === 'nest' && inner === `${leaf}.module`);
  };

  const edges = new Map();
  const deep = [];
  const wrongDirection = [];
  for (const file of files) {
    if (!includeTests && isTest(file)) continue;
    const from = unitOf(file);
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(importRe)) {
      const spec = match[1] ?? match[2] ?? match[3];
      const resolved = resolveImport(file, spec);
      if (!resolved || !resolved.startsWith(root)) continue;
      const to = unitOf(resolved);
      if (to.name === from.name) continue;
      const rel = path.relative(root, file);
      if (from.kind !== 'app' && from.kind !== 'root' && to.kind !== 'app' && to.kind !== 'root') {
        const key = `${from.name} -> ${to.name}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
      if (to.kind === 'feature' && !isPublic(to) && from.kind !== 'app')
        deep.push({ from: rel, to: path.relative(root, resolved), toUnit: to.name });
      const lowLevel = ['shared', 'infra', 'common'];
      if (lowLevel.includes(from.kind) && to.kind === 'feature')
        wrongDirection.push({ from: rel, to: path.relative(root, resolved), rule: `${from.kind} must not import a feature` });
      if (from.kind === 'infra' && to.kind === 'shared' && kindOfProject === 'nest')
        wrongDirection.push({ from: rel, to: path.relative(root, resolved), rule: 'infra must not import app-level shared code' });
    }
  }

  const graph = new Map();
  for (const key of edges.keys()) {
    const [a, b] = key.split(' -> ');
    if (!graph.has(a)) graph.set(a, new Set());
    graph.get(a).add(b);
  }
  const cyclesPairs = [];
  for (const key of edges.keys()) {
    const [a, b] = key.split(' -> ');
    if (a < b && edges.has(`${b} -> ${a}`)) cyclesPairs.push({ a, b, ab: edges.get(key), ba: edges.get(`${b} -> ${a}`) });
  }
  const sccs = tarjan(graph).filter((c) => c.length > 2);

  const top = fs.readdirSync(root, { withFileTypes: true });
  const rootFiles = top.filter((e) => e.isFile() && /\.(ts|tsx)$/.test(e.name) && !e.name.endsWith('.d.ts')).map((e) => e.name);
  const strayRootFiles = rootFiles.filter((f) => !config.allowedRootFiles.includes(f) && !isTest(f));
  const dirs = top.filter((e) => e.isDirectory()).map((e) => e.name);
  const fileDirClashes = rootFiles.filter((f) => dirs.includes(f.replace(/\.(ts|tsx)$/, ''))).map((f) => `${f} next to ${f.replace(/\.(ts|tsx)$/, '')}/`);
  const units = new Map();
  for (const file of files) {
    const u = unitOf(file);
    if (!units.has(u.name)) units.set(u.name, u.kind);
  }
  const kinds = new Set([...units.entries()].filter(([n]) => !n.includes('/') && n !== '(root)').map(([, k]) => k));
  const mixedRoot = !dirs.some((d) => config.containers.includes(d)) && kinds.has('feature') && (kinds.has('shared') || kinds.has('infra'));

  const featureNames = [...units.entries()].filter(([, k]) => k === 'feature').map(([n]) => n.split('/').pop());
  const singular = (s) => s.replace(/ies$/, 'y').replace(/s$/, '');
  const misplaced = [];
  for (const bucket of [...config.bucketNames, 'shared/components']) {
    const dir = path.join(root, bucket);
    if (!fs.existsSync(dir)) continue;
    for (const file of walk(dir)) {
      if (isTest(file)) continue;
      const base = path.basename(file).toLowerCase();
      const words = path
        .basename(file)
        .replace(/\.(tsx?|mts|cts)$/, '')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
      const owner = featureNames.find((name) => {
        const aliases = [singular(name), name, ...(config.featureAliases[name] ?? [])];
        return aliases.some((alias) => words.includes(alias.toLowerCase()));
      });
      const importsFeature = [...fs.readFileSync(file, 'utf8').matchAll(importRe)]
        .map((m) => resolveImport(file, m[1] ?? m[2] ?? m[3]))
        .filter(Boolean)
        .map((r) => unitOf(r))
        .find((u) => u.kind === 'feature');
      if (owner || importsFeature)
        misplaced.push({
          file: path.relative(root, file),
          belongsTo: importsFeature?.name ?? owner,
          why: importsFeature ? 'imports the feature' : 'named after the feature',
        });
    }
  }

  const flatFolders = [];
  for (const [name, kind] of units) {
    if (name === '(root)' || kind === 'app') continue;
    const dir = path.join(root, name);
    if (!fs.existsSync(dir)) continue;
    const direct = fs.readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f) && !isTest(f));
    if (direct.length > config.flatFolderLimit) flatFolders.push({ unit: name, files: direct.length });
  }

  const scattered = [];
  for (const name of featureNames) {
    const entity = singular(name);
    if (entity.length < 3) continue;
    const homes = new Map();
    for (const file of files) {
      if (isTest(file)) continue;
      const u = unitOf(file);
      if (u.name.split('/').pop() === name || u.kind === 'app' || u.kind === 'root') continue;
      const stem = path.basename(file).toLowerCase();
      if (stem.startsWith(`${entity}-`) || stem.startsWith(`${entity}.`)) homes.set(u.name, [...(homes.get(u.name) ?? []), path.relative(root, file)]);
    }
    if (homes.size > 0) scattered.push({ entity, unit: name, elsewhere: [...homes.values()].flat() });
  }

  const dataAccess = [];
  if (kindOfProject === 'nest') {
    for (const file of files) {
      if (isTest(file) || !/\.(service|executor|processor)\.ts$/.test(file)) continue;
      const text = fs.readFileSync(file, 'utf8');
      const raw = (text.match(/\$queryRaw|\$executeRaw/g) ?? []).length;
      const orm = (text.match(/\b(?:this\.)?(?:prisma|tx)\.[a-z]\w*\.(?:find|create|update|delete|upsert|count|aggregate|groupBy)/g) ?? []).length;
      if (raw + orm >= 3) dataAccess.push({ file: path.relative(root, file), raw, orm });
    }
  }

  return { root: srcRoot, project: kindOfProject, scattered, dataAccess, cyclesPairs, sccs, deep, wrongDirection, strayRootFiles, fileDirClashes, mixedRoot, misplaced, flatFolders };
}

function tarjan(graph) {
  let index = 0;
  const stack = [];
  const meta = new Map();
  const out = [];
  const nodes = new Set([...graph.keys(), ...[...graph.values()].flatMap((s) => [...s])]);
  const visit = (v) => {
    meta.set(v, { index, low: index, on: true });
    index += 1;
    stack.push(v);
    for (const w of graph.get(v) ?? []) {
      if (!meta.has(w)) {
        visit(w);
        meta.get(v).low = Math.min(meta.get(v).low, meta.get(w).low);
      } else if (meta.get(w).on) meta.get(v).low = Math.min(meta.get(v).low, meta.get(w).index);
    }
    if (meta.get(v).low === meta.get(v).index) {
      const comp = [];
      let w;
      do {
        w = stack.pop();
        meta.get(w).on = false;
        comp.push(w);
      } while (w !== v);
      out.push(comp);
    }
  };
  for (const n of nodes) if (!meta.has(n)) visit(n);
  return out;
}

function findEslintConfig(start) {
  let dir = path.resolve(start);
  while (true) {
    for (const name of ['eslint.config.mjs', 'eslint.config.js', 'eslint.config.cjs', 'eslint.config.ts', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc']) {
      const file = path.join(dir, name);
      if (fs.existsSync(file)) return file;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const results = roots.map(analyse);
const eslintFile = findEslintConfig(roots[0]);
const eslintText = eslintFile ? fs.readFileSync(eslintFile, 'utf8') : '';
const boundaryRule = /boundaries\/|eslint-plugin-boundaries|no-restricted-paths|no-restricted-imports[\s\S]{0,400}patterns/.test(eslintText);

const errorCount = results.reduce((n, r) => n + r.cyclesPairs.length + r.sccs.length + r.deep.length + r.wrongDirection.length, 0) + (boundaryRule ? 0 : 1);
const warnCount = results.reduce((n, r) => n + r.scattered.length + r.strayRootFiles.length + r.fileDirClashes.length + (r.mixedRoot ? 1 : 0) + r.misplaced.length + r.flatFolders.length, 0);

if (flag('--json')) {
  console.log(JSON.stringify({ results, eslint: { file: eslintFile, boundaryRule }, errorCount, warnCount }, null, 2));
} else {
  const lines = ['# Architecture boundary check', ''];
  lines.push(`ESLint boundary rule: ${boundaryRule ? 'present' : 'MISSING'}${eslintFile ? ` (${path.relative(process.cwd(), eslintFile)})` : ' (no ESLint config found)'}`, '');
  for (const r of results) {
    lines.push(`## ${r.root} (${r.project})`, '');
    const section = (title, items, fmt) => {
      lines.push(`### ${title}: ${items.length}`);
      for (const item of items.slice(0, 40)) lines.push(`- ${fmt(item)}`);
      if (items.length > 40) lines.push(`- ... and ${items.length - 40} more`);
      lines.push('');
    };
    section('Errors - two-way dependencies between units', r.cyclesPairs, (c) => `${c.a} <-> ${c.b} (${c.ab} imports one way, ${c.ba} the other)`);
    section('Errors - longer import cycles', r.sccs, (c) => c.join(' -> '));
    section('Errors - deep imports into another unit (bypass its index)', r.deep, (d) => `${d.from} -> ${d.to}`);
    section('Errors - wrong dependency direction', r.wrongDirection, (d) => `${d.from} -> ${d.to} (${d.rule})`);
    section('Warnings - loose files in the source root', r.strayRootFiles, (f) => f);
    section('Warnings - file and folder with the same name', r.fileDirClashes, (f) => f);
    lines.push(`### Warnings - features and shared code mixed at the root: ${r.mixedRoot ? 'yes (no features/ or modules/ container)' : 'no'}`, '');
    section('Warnings - files in components/ or pages/ that belong to a feature', r.misplaced, (m) => `${m.file} -> ${m.belongsTo} (${m.why})`);
    section(`Warnings - flat folders with more than ${config.flatFolderLimit} files`, r.flatFolders, (f) => `${f.unit}: ${f.files} files`);
    section('Warnings - logic of one entity living outside its unit', r.scattered, (s) => `${s.entity} (home: ${s.unit}): ${s.elsewhere.join(', ')}`);
    if (r.project === 'nest')
      section('Info - services that query the database directly (no repository layer)', r.dataAccess, (d) => `${d.file}: ${d.raw} raw SQL, ${d.orm} ORM calls`);
  }
  lines.push(`Total: ${errorCount} errors, ${warnCount} warnings`);
  console.log(lines.join('\n'));
}
process.exit(flag('--strict') && errorCount > 0 ? 1 : 0);
