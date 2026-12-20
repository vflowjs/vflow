<style>
  .post-author { display: flex; align-items: center; gap: 12px; margin: 16px 0 24px; }
  .post-author img { width: 40px; height: 40px; border-radius: 50%; }
  .post-author-name { display: block; font-weight: 600; color: var(--ng-doc-heading-color); }
  .post-author time { display: block; font-size: 0.875em; color: var(--ng-doc-text-muted); }
</style>

<div class="post-author">
  <img src="https://github.com/artem-mangilev.png?size=80" alt="" width="40" height="40" />
  <div>
    <span class="post-author-name">Artem Mangilev</span>
    <time datetime="2026-12-20">December 20, 2026</time>
  </div>
</div>

Demos in these docs now have a `</>` button. It opens the demo as a real Angular project: a file tree, an editor, a
terminal where `npm install` and `ng serve` run, and a live preview that rebuilds as you type. Try it on
[Curves](/docs/edges/curves).

There is no server behind it. This site is a folder of static files on GitHub Pages, and the playground is part of that
folder. Node.js, npm and the Angular CLI all run in your tab, thanks to [mimic](https://www.mimicjs.com/).

## What mimic is

[Mimic](https://github.com/mimic-js/mimic) is a dev container that lives in a browser tab. I built it myself, and it's
open source under MIT. The idea is the same as in StackBlitz WebContainers, but you serve the runtime from your own
site: no vendor service, no API key.

Here's what it can do:

- **Node.js.** Programs written for Node 22 run in Web Workers, with ES modules, CommonJS, the common built-in modules
  and SQLite.
- **Package managers.** npm, pnpm and Yarn are the real CLIs, and they install real packages from the registry.
- **Native tools.** esbuild, Rollup and Rspack run as the WebAssembly builds their authors publish.
- **Files and shell.** All processes share one file system in memory. You can fill it from an object or an archive, and
  export it back. Package scripts run in a shell with commands like `ls`, `cp` and `sed`.
- **Servers.** When a program listens on a port, you get a URL for an iframe. HTTP streaming, WebSockets and cookies
  work, so hot reload does too.

Its browser tests run Angular, React, Vue, Svelte, Solid and Astro projects, servers on Express, Fastify and NestJS, and
tools like webpack, Vitest and ESLint.

The whole API is one class:

```ts
import { Mimic } from '@mimic-js/runtime';

const container = await Mimic.boot();
await container.fs.mount(files);

container.endpoints.on('published', ({ url }) => {
  iframe.src = url;
});

const install = await container.spawn('npm', ['install']);
await install.exit;
await container.spawn('npm', ['start']);
```

That's almost all the playground does. The rest is the UI around it: CodeMirror for the editor and xterm.js for the
terminal.

## One project, many demos

I didn't want to keep a separate project for every demo. So there is one Angular project with everything demos share, and
only the demo changes:

- **The shared part:** `package.json` with its lock file, `angular.json`, `tsconfig.json`, the styles, the
  [UI kit](/packages/ui/overview) and a few helpers.
- **The demo:** the component you see on the page, plus the files it imports.

Both come from the sources of the docs. Vite puts them into the build as plain text:

```ts
const pages = import.meta.glob('../categories/**/*.ts', { query: '?raw', import: 'default', eager: true });
```

When you open a demo, the playground finds its component, follows the relative imports to collect the other files, and
places them in the project. Then it writes a `main.ts` that renders that component:

```ts
import { CurvesDemoComponent } from './app/curves-demo.component';

@Component({
  selector: 'app-root',
  imports: [NgComponentOutlet],
  template: '<ng-container *ngComponentOutlet="demo" />',
})
class AppComponent {
  protected readonly demo = CurvesDemoComponent;
}
```

The result is an object with paths and file contents. It goes to `container.fs.mount()`, and from there it's an ordinary
Angular project: `npm install`, `ng serve`, done. The code in the playground can't drift away from the code in the docs,
because it's the same file.

One project for all demos also means one set of packages. After the first install, the playground keeps `node_modules` in
the browser cache, so the next demo doesn't download them again.

## Making it work on GitHub Pages

Mimic needs `SharedArrayBuffer`, and the browser only gives it to a page that is cross-origin isolated. For that, the page
and the files of the runtime must come with two headers:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

GitHub Pages doesn't let you set headers. So the playground registers a small service worker, which takes the
response and adds the headers on the way to the page. Here it is, slightly shortened:

```js
self.addEventListener('fetch', (event) => {
  event.respondWith(
    fetch(event.request).then((response) => {
      const headers = new Headers(response.headers);
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp');

      return new Response(response.body, { status: response.status, headers });
    }),
  );
});
```

On your first visit the page registers the worker and reloads once. After that it's isolated.

The worker only handles addresses that start with `/playground`, so the rest of the site never goes through it. The files
of mimic need the headers too, so the build copies them from the npm package as they are, into `/playground-runtime/`.
The page loads them from there:

```ts
const { Mimic } = await import(new URL('playground-runtime/mimic.js', document.baseURI).href);
```

Mimic also has a Vite plugin, `mimic()`, which sends the headers from the dev server. If your host can send them in
production too, use it and skip the worker and the copying. Here the worker does the job everywhere, so I didn't need the
plugin.

## Sharing without a backend

Your edits have to live somewhere, and there is no database. So they live in the address: the playground compresses the
files you changed and puts them after the `#`. Copy the link, and whoever opens it gets your version. Browsers don't send
that part of the address to a server.

## What doesn't work yet

- **Safari.** A build in the container [fails there](https://github.com/mimic-js/mimic/issues/10), so the button is
  hidden until that's fixed. It's also hidden on phones, where there's no room for an editor.
- **The first start isn't instant.** Your browser installs an Angular project from npm, with the CLI and the compiler.
- **Mimic is experimental.** It's still 0.x, so the API may change.

If you want something like this for your own docs, take a look at [mimic](https://github.com/mimic-js/mimic) and at
[the playground's source](https://github.com/vflowjs/vflow/tree/main/apps/docs/src/app/playground). And if a demo
doesn't start for you, [open an issue](https://github.com/vflowjs/vflow/issues).
