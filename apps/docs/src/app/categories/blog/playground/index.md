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

A code playground in the docs usually means a third-party service or a backend of your own that runs people's code. There
is a third way: a playground with npm, a terminal and a dev server, made of nothing but static files on your own site.

I built one for this site, the documentation of vflow, an Angular library for node-based editors. It lives on GitHub
Pages. Press the `</>` button in the corner of this demo, and it opens as a real project that runs in your tab:

{{ NgDocActions.demoPane("CurvesDemoComponent") }}

The only thing it needs from outside is packages from the npm registry. This guide builds a small version of it in an
Angular app. With another framework, the steps are the same.

## What runs the code

Node.js in a tab is the work of [mimic](https://github.com/mimic-js/mimic), a dev container that lives in the browser. I
built it myself, and it's open source under MIT. The idea is the same as in StackBlitz WebContainers, but you serve the
runtime from your own site: no vendor service, no API key.

- **Node.js and npm.** Programs for Node 22 run in Web Workers and share one file system in memory. npm, pnpm and Yarn are
  the real CLIs.
- **Native tools.** esbuild, Rollup and Rspack run as the WebAssembly builds their authors publish.
- **Servers.** When a program listens on a port, you get a URL for an iframe. WebSockets work, so hot reload does too.

It's tested with Angular, React, Vue, Svelte, Solid and Astro projects, and with servers on Express, Fastify and NestJS.

## Step 1. Put the runtime on your site

The runtime is a handful of static files in an npm package:

```bash
npm install @mimic-js/runtime
```

Let the Angular CLI copy them into the build. Add them to `assets` in `angular.json`:

```json
"assets": [
  { "glob": "**/*", "input": "public" },
  {
    "glob": "{mimic.js,assets/**}",
    "input": "node_modules/@mimic-js/runtime/dist",
    "output": "playground-runtime"
  }
]
```

## Step 2. Isolate the page

Mimic needs `SharedArrayBuffer`, and the browser only gives it to a page that is cross-origin isolated. For that, the page
and the files of the runtime must come with two headers. How you add them depends on your host.

### Your host can set headers

Set both for every address that starts with `/playground`:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

For `ng serve`, put them into `headers` of the `serve` options in `angular.json`. That's all, go to step 3.

### Your host can't, like GitHub Pages

Then a small service worker adds them on the way to the page. Save it as `public/playground-sw.js`:

```js
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  if (new URL(event.request.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request).then((response) => {
      // A redirect: the browser follows it, and the next request comes here again.
      if (response.status === 0) return response;

      const headers = new Headers(response.headers);
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp');

      return new Response(response.body, { status: response.status, headers });
    }),
  );
});
```

On the first visit the page has to register the worker and reload, so it loads through it. A route guard is a good place
for that:

```ts
import { CanActivateFn } from '@angular/router';

export const isolatePage: CanActivateFn = async () => {
  if (crossOriginIsolated) return true;

  await navigator.serviceWorker.register('/playground-sw.js', { scope: '/playground' });
  await navigator.serviceWorker.ready;
  location.reload();

  return false;
};
```

The worker only handles addresses that start with `/playground`: the page itself and the files of the runtime. The rest of
the site never goes through it.

One more thing about GitHub Pages: it doesn't know the routes of your app. Copy `index.html` to `404.html` after the
build, and `/playground` will open.

## Step 3. Prepare the project

You don't need a separate project for every demo. One is enough: it has everything demos share, and only the demo
changes. Make a folder `playground-template` with a minimal Angular app.

`package.json`:

```json
{
  "private": true,
  "scripts": {
    "start": "ng serve"
  },
  "dependencies": {
    "@angular/common": "^22.2.0",
    "@angular/compiler": "^22.2.0",
    "@angular/core": "^22.2.0",
    "@angular/platform-browser": "^22.2.0",
    "rxjs": "~7.8.0"
  },
  "devDependencies": {
    "@angular/build": "^22.2.0",
    "@angular/cli": "^22.2.0",
    "@angular/compiler-cli": "^22.2.0",
    "typescript": "~6.0.3"
  }
}
```

Run `npm install --package-lock-only` in the folder to get `package-lock.json`. With it, npm in the browser doesn't have to
work out the versions.

`angular.json`:

```json
{
  "version": 1,
  "cli": { "analytics": false },
  "projects": {
    "app": {
      "projectType": "application",
      "root": "",
      "architect": {
        "build": {
          "builder": "@angular/build:application",
          "options": {
            "browser": "src/main.ts",
            "tsConfig": "tsconfig.json",
            "optimization": false
          }
        },
        "serve": {
          "builder": "@angular/build:dev-server",
          "options": { "buildTarget": "app:build" }
        }
      }
    }
  }
}
```

`tsconfig.json` and `src/index.html` can be tiny:

```json
{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "preserve" }, "files": ["src/main.ts"] }
```

```html
<!doctype html>
<html lang="en">
  <head>
    <base href="/" />
  </head>
  <body>
    <app-root></app-root>
  </body>
</html>
```

`src/main.ts`, which shows the demo:

```ts
import { NgComponentOutlet } from '@angular/common';
import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import Demo from './demo';

@Component({
  selector: 'app-root',
  imports: [NgComponentOutlet],
  template: '<ng-container *ngComponentOutlet="demo" />',
})
class App {
  protected readonly demo = Demo;
}

bootstrapApplication(App);
```

There is no `demo.ts` in the folder. The playground puts it there, and it's the same component your docs show on the page.
Give it a default export, so `main.ts` doesn't need its name:

{% raw %}

```ts
import { Component, signal } from '@angular/core';

@Component({
  selector: 'app-counter',
  template: '<button (click)="count.set(count() + 1)">Clicked {{ count() }} times</button>',
})
export default class Counter {
  protected readonly count = signal(0);
}
```

{% endraw %}

Both go to the site as static files. Two more entries in `assets`:

```json
{ "glob": "**/*", "input": "playground-template", "output": "playground-template" },
{ "glob": "**/*.ts", "input": "src/app/demos", "output": "playground-demos" }
```

## Step 4. Run it

First, two functions for working with mimic. One starts a container with the project in it, the other runs a command
there:

```ts
import type { Mimic } from '@mimic-js/runtime';

const TEMPLATE = ['package.json', 'package-lock.json', 'angular.json', 'tsconfig.json', 'src/index.html', 'src/main.ts'];

export async function createContainer(demo: string): Promise<Mimic> {
  // Imported by address: mimic looks for its workers next to itself, and the service worker only reaches files under
  // `/playground`.
  const { Mimic } = await import(/* @vite-ignore */ `${location.origin}/playground-runtime/mimic.js`);
  const container = await Mimic.boot();

  await container.fs.mkdir('src');
  for (const path of TEMPLATE) {
    const file = await fetch(`/playground-template/${path}`);
    await container.fs.writeFile(path, await file.text());
  }
  await container.fs.writeFile('src/demo.ts', demo);

  return container;
}

export async function run(container: Mimic, command: string, args: string[], print: (text: string) => void) {
  const process = await container.spawn(command, args);
  const decoder = new TextDecoder();
  const output = () => new WritableStream({ write: (chunk) => print(decoder.decode(chunk)) });
  process.stdout.pipeTo(output());
  process.stderr.pipeTo(output());

  return process.exit;
}
```

Now the component: an editor, the output of the commands and a preview.

{% raw %}

```ts
import { Component, inject, input, OnInit, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import type { Mimic } from '@mimic-js/runtime';
import { createContainer, run } from './container';

@Component({
  selector: 'app-playground',
  template: `
    <textarea #editor aria-label="Code" [value]="code()" (change)="save(editor.value)"></textarea>
    <pre>{{ output() }}</pre>
    <iframe title="Preview" [src]="preview()"></iframe>
  `,
})
export class Playground implements OnInit {
  private readonly sanitizer = inject(DomSanitizer);

  /** The name of the demo: `/playground?demo=counter`. */
  readonly demo = input.required<string>();

  protected readonly code = signal('');
  protected readonly output = signal('');
  protected readonly preview = signal<SafeResourceUrl | null>(null);

  private container?: Mimic;

  async ngOnInit() {
    const demo = await fetch(`/playground-demos/${this.demo()}.ts`);
    this.code.set(await demo.text());

    this.container = await createContainer(this.code());
    this.container.endpoints.on('published', ({ url }) => this.preview.set(this.sanitizer.bypassSecurityTrustResourceUrl(url)));

    const print = (text: string) => this.output.update((output) => output + text);
    await run(this.container, 'npm', ['install'], print);
    await run(this.container, 'npm', ['start'], print);
  }

  /** The dev server sees the change and updates the preview. */
  protected save(code: string) {
    this.container?.fs.writeFile('src/demo.ts', code);
  }
}
```

{% endraw %}

The last piece is the route. `withComponentInputBinding()` fills `demo` from the address, and the guard is the one from
step 2. If your host sets the headers, leave it out:

```ts
provideRouter([{ path: 'playground', component: Playground, canActivate: [isolatePage] }], withComponentInputBinding());
```

Open it from your demos with a plain link and not `routerLink`, since the page has to load anew to be isolated:

```html
<a href="/playground?demo=counter" target="_blank">Open in playground</a>
```

That's a working playground. To keep the code short, it edits one file, `src/demo.ts`. For more files, show a list of
them and pass the path of the open one to `writeFile()`. That's what the playground of this site does, with CodeMirror
instead of the textarea and xterm.js instead of the `<pre>`.

## Step 5. Make it fast and shareable

### Keep the packages

Every visit downloads the same packages, since all demos share one project. Keep them in the browser instead: after the
first install, export `node_modules` as an archive and put it into the Cache API. Add this next to `run()`:

```ts
/** Change the name together with the lock file. */
const PACKAGES = '/node_modules-1.tar';

export async function install(container: Mimic, print: (text: string) => void) {
  const cache = await caches.open('playground');
  const packages = await cache.match(PACKAGES);

  if (packages) {
    await container.fs.mount(await packages.arrayBuffer(), { mountPoint: 'node_modules' });
  }
  await run(container, 'npm', ['install'], print);

  if (!packages) {
    const archive = await container.fs.export('node_modules', { format: 'tar' });
    await cache.put(PACKAGES, new Response(archive as Uint8Array<ArrayBuffer>));
  }
}
```

In the component, it takes the place of `npm install`:

```ts
await install(this.container, print);
await run(this.container, 'npm', ['start'], print);
```

### Keep the edits

There is no database, so the edits live in the address, after the `#`. Copy the link, and whoever opens it gets your
version. Browsers don't send that part of the address to a server. The router can do it for you:

```ts
private readonly router = inject(Router);
private readonly route = inject(ActivatedRoute);

protected save(code: string) {
  this.container?.fs.writeFile('src/demo.ts', code);
  this.router.navigate([], {
    relativeTo: this.route,
    fragment: code,
    queryParamsHandling: 'preserve',
    replaceUrl: true,
  });
}
```

And in `ngOnInit()`, take the code from the address if it's there:

```ts
this.code.set(this.route.snapshot.fragment ?? (await demo.text()));
```

### Think about whose code it is

A shared link runs someone else's code on the origin of your site. For docs without accounts that's fine. If your site has
a login, or your demos use the Angular router, give the playground a domain of its own with
[`previewOrigin`](https://github.com/mimic-js/mimic/blob/main/packages/runtime/README.md#running-the-container-on-a-preview-origin).

## Where to go next

That's the whole playground: static files on your own site, and no service to sign up for. From here you can give it a
better editor, a file tree or demos made of several files. These links will help:

- [mimic on GitHub](https://github.com/mimic-js/mimic): the project itself. If something doesn't start in it,
  [open an issue](https://github.com/mimic-js/mimic/issues).
- [The guide to `@mimic-js/runtime`](https://github.com/mimic-js/mimic/blob/main/packages/runtime/README.md): headers,
  preview origins, and setup for Vite, webpack or no bundler at all.
- [The source of this site's playground](https://github.com/vflowjs/vflow/tree/main/apps/docs/src/app/playground): the same
  idea with CodeMirror, xterm.js, a file tree and compressed links.
- [Its project template](https://github.com/vflowjs/vflow/tree/main/apps/docs/src/app/playground/template): an Angular app
  with Tailwind CSS that all demos here share.
