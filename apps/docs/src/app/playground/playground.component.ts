import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import type { FileSystemTree, Mimic } from '@mimic-js/runtime';
import { basicSetup, EditorView } from 'codemirror';
import { injectDocsTheme } from '../shared/docs-theme';
import { decodeFiles, demoProject, encodeFiles } from './project';

/** A folder of the file tree. */
interface Folder {
  name: string;
  path: string;
  folders: Folder[];
  files: { name: string; path: string }[];
}

function folderOf(paths: string[]): Folder {
  const root: Folder = { name: '', path: '', folders: [], files: [] };

  for (const path of paths) {
    const names = path.split('/');
    const name = names.pop()!;
    let folder = root;
    for (const part of names) {
      let child = folder.folders.find((candidate) => candidate.name === part);
      if (!child) folder.folders.push((child = { name: part, path: `${folder.path}${part}/`, folders: [], files: [] }));
      folder = child;
    }
    folder.files.push({ name, path });
  }

  return root;
}

/** Colors and cursor movements a terminal would interpret. */
// eslint-disable-next-line no-control-regex -- the escape character is what the sequences start with
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

/** Set before the one reload that puts the page under the service worker, so a browser that stays unisolated stops. */
const RELOADED = 'playground-reloaded';

/**
 * `/playground?demo=<page>/<component>` runs a demo of the docs as an Angular project in the tab: its files in a tree
 * and an editor, and the application `ng serve` builds from them in a frame. The project runs in a container of
 * `@mimic-js/runtime`, in this page and on this origin. Edited files are kept in the fragment of the address, so they
 * survive a reload, live as long as the tab does, and travel with a copied link.
 */
@Component({
  selector: 'app-playground',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet],
  host: {
    // The page fills the window under the navbar. Fixed, so nothing of the shell adds to its height: on a narrow
    // window it covers the row of section tabs the shell puts above a page.
    class:
      'fixed inset-x-0 top-(--ng-doc-navbar-height) bottom-0 flex bg-doc-base-0 text-sm text-doc-text max-md:flex-col',
  },
  template: `
    @if (paths().length) {
      <nav
        class="w-56 shrink-0 overflow-auto border-r border-doc-border p-2 max-md:h-40 max-md:w-auto"
        aria-label="Files">
        <ng-container *ngTemplateOutlet="tree; context: { $implicit: folder() }" />
      </nav>

      <section class="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Editor">
        <header class="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-doc-border px-3">
          <span class="truncate font-doc-mono text-doc-muted">{{ active() }}</span>
          <button
            type="button"
            class="cursor-pointer rounded-md border border-doc-border bg-transparent px-2 py-1 text-doc-text hover:bg-doc-base-1 focus-visible:outline-2 focus-visible:outline-doc-primary disabled:cursor-default disabled:opacity-50"
            [disabled]="!changed()"
            (click)="reset()">
            Reset
          </button>
        </header>
        <div #editor class="min-h-0 flex-1"></div>
      </section>

      <section
        class="flex min-h-0 min-w-0 flex-1 flex-col border-l border-doc-border max-md:border-t max-md:border-l-0"
        aria-label="Preview">
        @if (preview(); as src) {
          <iframe #frame class="size-full border-0" title="Preview" [src]="src" (load)="themeFrame()"></iframe>
        } @else {
          <p class="m-0 flex h-10 shrink-0 items-center border-b border-doc-border px-3" role="status">
            {{ status() }}
          </p>
          <!-- A reversed column keeps the end of the output in view as it grows. -->
          <div class="flex min-h-0 flex-1 flex-col-reverse overflow-auto">
            <pre class="m-0 p-3 font-doc-mono text-xs whitespace-pre-wrap text-doc-muted">{{ output() }}</pre>
          </div>
        }
      </section>
    } @else {
      <div class="m-auto max-w-md px-6 text-center" role="status">
        <h1 class="mt-0 mb-2 text-2xl text-doc-heading">Playground</h1>
        <p class="m-0 text-base">{{ status() }}</p>
      </div>
    }

    <ng-template #tree let-folder>
      @for (child of folder.folders; track child.path) {
        <!-- The files of the demo are in view; what every demo shares is one click away. -->
        <details [open]="child.path === 'src/' || child.path.startsWith('src/app/')">
          <summary class="cursor-pointer rounded-md px-2 py-1 hover:bg-doc-base-1">{{ child.name }}</summary>
          <div class="pl-3">
            <ng-container *ngTemplateOutlet="tree; context: { $implicit: child }" />
          </div>
        </details>
      }
      @for (file of folder.files; track file.path) {
        <button
          type="button"
          class="block w-full cursor-pointer truncate rounded-md border-0 bg-transparent px-2 py-1 text-left text-doc-text hover:bg-doc-base-1 focus-visible:outline-2 focus-visible:outline-doc-primary aria-[current=true]:bg-doc-base-2 aria-[current=true]:text-doc-heading"
          [attr.aria-current]="file.path === active() ? 'true' : null"
          (click)="active.set(file.path)">
          {{ file.name }}
        </button>
      }
    </ng-template>
  `,
})
export class PlaygroundComponent {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly theme = injectDocsTheme();
  private readonly id = inject(ActivatedRoute).snapshot.queryParamMap.get('demo');

  private readonly editor = viewChild<ElementRef<HTMLElement>>('editor');
  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('frame');

  /** The files of the demo as the docs have them, and as they are now. */
  private pristine: Record<string, string> = {};
  private files: Record<string, string> = {};
  /** Edited files the container does not have yet. */
  private readonly unsaved = new Set<string>();
  private container?: Mimic;
  private saving?: ReturnType<typeof setTimeout>;

  protected readonly paths = signal<string[]>([]);
  protected readonly folder = computed(() => folderOf(this.paths()));
  /** The file in the editor. */
  protected readonly active = signal('');
  /** Whether any file differs from the demo of the docs. */
  protected readonly changed = signal(false);
  /** Changes when the files changed without the editor: it shows the active file again. */
  private readonly restored = signal(0);

  protected readonly status = signal('');
  protected readonly output = signal('');
  /** The address of the dev server of the project, once it listens. */
  protected readonly preview = signal<SafeResourceUrl | null>(null);

  constructor() {
    // A server render has no container to start, and a page without a demo says so in the browser only.
    afterNextRender(() => void this.start().catch((error) => this.status.set(error?.message ?? String(error))));

    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.saving);
      void this.container?.teardown();
    });

    // One editor per file and theme: opening another file or switching the theme builds it again.
    effect((onCleanup) => {
      const host = this.editor()?.nativeElement;
      const path = this.active();
      const dark = this.theme() === 'dark';
      this.restored();
      if (!host || !path) return;

      const view = new EditorView({
        parent: host,
        doc: this.files[path],
        extensions: [
          basicSetup,
          path.endsWith('.ts') ? javascript({ typescript: true }) : [],
          dark ? oneDark : [],
          EditorView.theme({ '&': { height: '100%' }, '.cm-scroller': { overflow: 'auto' } }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) this.edit(path, update.state.doc.toString());
          }),
        ],
      });
      onCleanup(() => view.destroy());
    });

    effect(() => {
      this.theme();
      untracked(() => this.themeFrame());
    });
  }

  /** The preview is a document of this origin, so the theme of the page is written straight into it. */
  protected themeFrame(): void {
    this.frame()?.nativeElement.contentDocument?.documentElement.setAttribute('data-vui-theme', this.theme());
  }

  protected reset(): void {
    for (const [path, code] of Object.entries(this.pristine)) {
      if (this.files[path] === code) continue;
      this.files[path] = code;
      this.unsaved.add(path);
    }
    this.restored.update((count) => count + 1);
    void this.save();
  }

  private edit(path: string, code: string): void {
    this.files[path] = code;
    this.unsaved.add(path);
    clearTimeout(this.saving);
    // A pause in typing: the dev server rebuilds on every write.
    this.saving = setTimeout(() => void this.save(), 400);
  }

  /** Writes edited files to the container, where the dev server watches them, and all changes to the address. */
  private async save(): Promise<void> {
    if (this.container) {
      const paths = [...this.unsaved];
      this.unsaved.clear();
      await Promise.all(paths.map((path) => this.container!.fs.writeFile(path, this.files[path])));
    }

    const changes = Object.fromEntries(
      Object.entries(this.files).filter(([path, code]) => this.pristine[path] !== code),
    );
    const count = Object.keys(changes).length;
    this.changed.set(count > 0);
    // The whole address: a fragment alone would resolve against `<base href="/">` and drop the page and the demo.
    const address = location.pathname + location.search;
    history.replaceState(history.state, '', count ? `${address}#${await encodeFiles(changes)}` : address);
  }

  private async start(): Promise<void> {
    if (!this.id) {
      this.status.set('The playground runs a demo of the documentation: open one with the link above a demo.');

      return;
    }

    const project = demoProject(this.id);

    if (!crossOriginIsolated) {
      // The host sends no isolation headers: the service worker adds them to a page that loads through it.
      this.status.set('Preparing the playground…');
      if (!navigator.serviceWorker || sessionStorage.getItem(RELOADED)) {
        throw new Error('The playground needs a cross-origin isolated page, which this browser did not provide.');
      }
      await navigator.serviceWorker.register('/playground-sw.js', { scope: '/playground' });
      await navigator.serviceWorker.ready;
      sessionStorage.setItem(RELOADED, '1');
      location.reload();

      return;
    }
    sessionStorage.removeItem(RELOADED);

    // A fragment that is no set of files (a link cut short) opens the demo as it is.
    const changes = await decodeFiles(location.hash.slice(1)).catch(() => ({}));
    this.pristine = project.files;
    this.files = { ...project.files, ...changes };
    this.changed.set(Object.keys(changes).length > 0);
    this.paths.set(Object.keys(this.files).sort());
    this.active.set(project.entry);

    await this.run();
  }

  /** Starts the container with the files, installs the packages and runs the dev server until the page is left. */
  private async run(): Promise<void> {
    this.status.set('Starting the container…');
    // The runtime is served as it is published, beside the site: its entry finds its workers next to itself.
    const { Mimic } = (await import(
      /* @vite-ignore */ new URL('playground-runtime/mimic.js', document.baseURI).href
    )) as typeof import('@mimic-js/runtime');
    const container = await Mimic.boot();

    const mounted = (folder: Folder): FileSystemTree =>
      Object.fromEntries([
        ...folder.folders.map((child) => [child.name, { directory: mounted(child) }]),
        ...folder.files.map((file) => [file.name, { file: { contents: this.files[file.path] } }]),
      ]);
    await container.fs.mount(mounted(this.folder()));
    // From here an edit is written to the container; what was typed while it started is written now.
    this.container = container;
    await this.save();

    container.endpoints.on('published', ({ url }) =>
      this.preview.set(this.sanitizer.bypassSecurityTrustResourceUrl(url)),
    );
    container.endpoints.on('unpublished', () => this.preview.set(null));

    this.status.set('Installing the packages…');
    if (await this.execute('npm', ['install', '--no-audit', '--no-fund'])) throw new Error('npm install failed.');

    this.status.set('Starting the dev server…');
    throw new Error(`The dev server stopped with code ${await this.execute('npm', ['start'])}.`);
  }

  /** Runs a program of the container with its output on the page; resolves with its exit code. */
  private async execute(command: string, args: string[]): Promise<number> {
    const print = (text: string) => this.output.update((output) => (output + text).replace(ANSI, '').slice(-20_000));
    // A decoder per stream: a character may arrive in two chunks.
    const printed = () => {
      const decoder = new TextDecoder();

      return new WritableStream<Uint8Array>({ write: (chunk) => print(decoder.decode(chunk, { stream: true })) });
    };

    print(`$ ${command} ${args.join(' ')}\n`);
    const process = await this.container!.spawn(command, args);
    void process.stdout.pipeTo(printed());
    void process.stderr.pipeTo(printed());

    return process.exit;
  }
}
