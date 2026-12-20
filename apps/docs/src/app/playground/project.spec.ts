// @vitest-environment node
// The project is built from text alone, and jsdom has no CompressionStream.
/// <reference types="vite/client" />
import { decodeFiles, demoProject, encodeFiles, imports } from './project';

/** The pages as their authors wrote them: every `demo()` and `demoPane()` of a page is a demo with a button. */
const PAGES = import.meta.glob<string>('../categories/**/*.md', { query: '?raw', import: 'default', eager: true });

const demos = Object.entries(PAGES).flatMap(([path, markdown]) =>
  [...markdown.matchAll(/NgDocActions\.demo(?:Pane)?\("(\w+)"/g)].map(
    ([, name]) => `${path.slice('../categories/'.length, path.lastIndexOf('/'))}/${name}`,
  ),
);

describe('the playground project of a demo', () => {
  it('is found for every demo of the docs but the carousel of the blog', () => {
    expect(demos.length).toBeGreaterThan(60);

    for (const id of demos.filter((demo) => !demo.endsWith('/ApplicationsCarouselComponent'))) {
      const { files, entry } = demoProject(id);
      const packages = Object.keys(JSON.parse(files['package.json']).dependencies);

      expect(files[entry], id).toContain(`export class ${id.slice(id.lastIndexOf('/') + 1)}`);

      // Every package a file imports is one of the template, so the lock file has it.
      const missing = Object.entries(files)
        .filter(([path]) => path.endsWith('.ts'))
        .flatMap(([, code]) => imports(code, false))
        .filter((specifier) => !['@docs/shared', '@vflow/ui'].includes(specifier))
        .filter((specifier) => !packages.some((name) => `${specifier}/`.startsWith(`${name}/`)));
      expect(missing, id).toEqual([]);
    }
  });

  it('pins every package of the manifest in the lock file', () => {
    const { files } = demoProject(demos[0]);
    const manifest = JSON.parse(files['package.json']);
    const locked = JSON.parse(files['package-lock.json']).packages[''];

    expect(locked.dependencies).toEqual(manifest.dependencies);
    expect(locked.devDependencies).toEqual(manifest.devDependencies);
  });

  it('rejects a demo the docs do not have', () => {
    expect(() => demoProject('docs/edges/curves/NoSuchComponent')).toThrow('There is no demo');
  });

  it('carries edited and deleted files through the fragment of an address', async () => {
    const files = { 'src/app/demo.component.ts': 'const text = "путь → 路径";\n'.repeat(50), 'src/app/gone.ts': null };
    const fragment = await encodeFiles(files);

    expect(fragment).toMatch(/^[\w-]+$/);
    expect(fragment.length).toBeLessThan(JSON.stringify(files).length / 5);
    expect(await decodeFiles(fragment)).toEqual(files);
    await expect(decodeFiles('not-a-fragment')).rejects.toThrow();
  });
});
