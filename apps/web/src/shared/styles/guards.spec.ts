import { readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const root = resolve(process.cwd(), 'src');
const files = (readdirSync(root, { recursive: true }) as string[])
  .filter((f) => /\.(css|tsx|ts)$/.test(f) && !/\.spec\.tsx?$/.test(f) && !f.endsWith('schema.d.ts'))
  .map((f) => ({ path: relative(root, resolve(root, f)), text: readFileSync(resolve(root, f), 'utf8') }));

describe('style guards', () => {
  it('finds the sources it is meant to scan', () => {
    expect(files.map((f) => f.path)).toContain('shared/styles/tokens.css');
  });

  it('keeps raw colours in tokens.css', () => {
    const allowed = new Set(['shared/styles/tokens.css']);
    const offenders = files.filter((f) => !allowed.has(f.path) && /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(f.text)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('keeps interface text in English', () => {
    const offenders = files.filter((f) => /[\u0400-\u04FF]/.test(f.text)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('keeps backdrop-filter in glass.css', () => {
    const offenders = files.filter((f) => f.path !== 'shared/styles/glass.css' && f.text.includes('backdrop-filter')).map((f) => f.path);
    expect(offenders).toEqual([]);
  });
});
