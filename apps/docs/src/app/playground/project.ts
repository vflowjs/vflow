/// <reference types="vite/client" />
// The project the playground runs for a demo: the files of `template/`, what every demo shares (`@docs/shared`, the
// `@vflow/ui` parts, `demo.css`) and the demo itself with the files it imports. All of it is the source of the docs,
// read at build time, so a demo in the playground is the demo of its page.
import demoCss from '../../demo.css?raw';

/** Sources by path, with the `from` at the start of each path replaced by `to`. */
function moved(sources: Record<string, string>, from: string, to: string): Record<string, string> {
  return Object.fromEntries(Object.entries(sources).map(([path, code]) => [to + path.slice(from.length), code]));
}

/** Every TypeScript file of the pages, by its path in `categories/`. */
const PAGES = moved(
  import.meta.glob<string>('../categories/**/*.ts', { query: '?raw', import: 'default', eager: true }),
  '../categories/',
  '',
);

/** The files that are the same for every demo, by their path in the project. */
const COMMON: Record<string, string> = {
  ...moved(
    import.meta.glob<string>('./template/**/*', { query: '?raw', import: 'default', eager: true }),
    './template/',
    '',
  ),
  // docs-theme.ts follows the theme toggle of NgDoc, which the project does not have; the index does not export it.
  ...moved(
    import.meta.glob<string>(['../shared/*.ts', '!../shared/docs-theme.ts'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
    '../shared/',
    'src/shared/',
  ),
  ...moved(
    import.meta.glob<string>('../../../libs/ui/**/*.{ts,css}', { query: '?raw', import: 'default', eager: true }),
    '../../../libs/ui/',
    'src/ui/',
  ),
  'src/demo.css': demoCss,
};

const LAYOUT = { '@vflow/layout': '^3.0.1' };

/**
 * What a demo may import beyond the packages of `template/package.json`: the packages to install, by the import. Only
 * what a demo imports is installed, since the browser downloads every package.
 */
export const EXTRAS: Record<string, Record<string, string>> = {
  '@vflow/routing': { '@vflow/routing': '^3.0.1' },
  '@vflow/auto-size': { '@vflow/auto-size': '^3.0.1' },
  '@vflow/layout': LAYOUT,
  '@vflow/layout/dagre': { ...LAYOUT, '@dagrejs/dagre': '^3.1.3' },
  '@vflow/layout/elk': { ...LAYOUT, elkjs: '^0.9.3' },
  '@vflow/layout/d3-hierarchy': { ...LAYOUT, 'd3-hierarchy': '^3.1.3' },
  '@vflow/layout/d3-force': { ...LAYOUT, 'd3-force': '^3.0.0' },
  'ngx-drag-drop': { 'ngx-drag-drop': '^22.1.0' },
};

/** The specifiers a file imports: relative ones (`./`, `../`) or the ones of packages. */
export function imports(code: string, relative: boolean): string[] {
  return [...code.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)]
    .map((match) => match[1])
    .filter((specifier) => specifier.startsWith('.') === relative);
}

/** The file of `PAGES` a relative import leads to. */
function resolve(from: string, specifier: string): string {
  const path = new URL(specifier, `file:///${from}`).pathname.slice(1);
  const file = [`${path}.ts`, `${path}/index.ts`].find((candidate) => candidate in PAGES);
  if (!file) throw new Error(`${from} imports ${specifier}, which is no file of the docs.`);

  return file;
}

export interface Project {
  /** Every file of the project by its path. */
  files: Record<string, string>;
  /** The file of the demo component. */
  entry: string;
}

/**
 * The project of a demo.
 * @param id - The folder of the page in `categories/`, which is the address of the page, and the name of the demo
 * component: `docs/edges/curves/CurvesDemoComponent`.
 */
export function demoProject(id: string): Project {
  const [, page, name] = /^(.+)\/(\w+)$/.exec(id) ?? [];
  const pageFile = `${page}/ng-doc.page.ts`;
  // The page imports its demos; a class name alone would not do, as two pages may have a demo of the same name.
  const imported = new RegExp(`import\\s*{[^}]*\\b${name}\\b[^}]*}\\s*from\\s*'([^']+)'`).exec(PAGES[pageFile] ?? '');
  if (!imported) throw new Error(`There is no demo "${id}".`);

  const sources = new Map<string, string>();
  const queue = [resolve(pageFile, imported[1])];
  for (const file of queue) {
    if (sources.has(file)) continue;
    sources.set(file, PAGES[file]);
    queue.push(...imports(PAGES[file], true).map((specifier) => resolve(file, specifier)));
  }

  // The files keep their layout under the folder they all share, so their relative imports hold.
  let root = queue[0].slice(0, queue[0].lastIndexOf('/') + 1);
  for (const file of sources.keys()) {
    while (!file.startsWith(root)) root = root.slice(0, root.lastIndexOf('/', root.length - 2) + 1);
  }
  const placed = (file: string) => `src/app/${file.slice(root.length)}`;

  const manifest = JSON.parse(COMMON['package.json']);
  for (const code of sources.values()) {
    for (const specifier of imports(code, false)) Object.assign(manifest.dependencies, EXTRAS[specifier]);
  }

  return {
    entry: placed(queue[0]),
    files: {
      ...COMMON,
      ...Object.fromEntries([...sources].map(([file, code]) => [placed(file), code])),
      'package.json': `${JSON.stringify(manifest, null, 2)}\n`,
      // The demo is rendered as its page renders it, through an outlet: a demo may have a selector or none.
      'src/main.ts': `import { NgComponentOutlet } from '@angular/common';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { ${name} } from './app/${queue[0].slice(root.length, -'.ts'.length)}';

@Component({
  selector: 'app-root',
  imports: [NgComponentOutlet],
  template: '<ng-container *ngComponentOutlet="demo" />',
})
class AppComponent {
  protected readonly demo = ${name};
}

bootstrapApplication(AppComponent, { providers: [provideZonelessChangeDetection()] }).catch((error) =>
  console.error(error),
);
`,
    },
  };
}

// Edited files travel in the fragment of the address, which no server sees and no host limits. `deflate-raw` is the
// CompressionStream format without a header or a checksum, so the shortest of the three; base64url needs no escaping.

/** Files as the fragment of an address. */
export async function encodeFiles(files: Record<string, string>): Promise<string> {
  const stream = new Response(JSON.stringify(files)).body!.pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  const base64 = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));

  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The files of a fragment written by `encodeFiles()`. Rejects for anything else. */
export async function decodeFiles(fragment: string): Promise<Record<string, string>> {
  const bytes = Uint8Array.from(atob(fragment.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
  const stream = new Response(bytes).body!.pipeThrough(new DecompressionStream('deflate-raw'));

  return JSON.parse(await new Response(stream).text());
}
