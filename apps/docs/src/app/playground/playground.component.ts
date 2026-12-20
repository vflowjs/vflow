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
  input,
  signal,
  untracked,
  viewChild,
  WritableSignal,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import type { FileSystemTree, Mimic } from '@mimic-js/runtime';
import type { FitAddon } from '@xterm/addon-fit';
import type { Terminal } from '@xterm/xterm';
import { basicSetup, EditorView } from 'codemirror';
import { injectDocsTheme } from '../shared/docs-theme';
import { editorOf } from './editor';
import { decodeFiles, demoProject, encodeFiles } from './project';

/** A folder of the file tree. */
interface Folder {
  name: string;
  path: string;
  folders: Folder[];
  files: { name: string; path: string; glyph?: string; color?: string }[];
}

/** The letters that stand for a kind of file in the tree, and their color. Any other file gets the sheet icon. */
const GLYPHS: [RegExp, string, string][] = [
  [/^angular\.json$/, 'A', 'text-red-600 dark:text-red-400'],
  [/\.ts$/, 'TS', 'text-blue-600 dark:text-blue-400'],
  [/\.m?js$/, 'JS', 'text-amber-600 dark:text-amber-400'],
  [/\.html$/, '<>', 'text-orange-600 dark:text-orange-400'],
  [/\.css$/, '#', 'text-sky-600 dark:text-sky-400'],
  [/\.json$/, '{}', 'text-amber-600 dark:text-amber-400'],
];

/** The tree of the files, and of the folders that have none: a folder is a path that ends with a slash. */
function folderOf(paths: string[]): Folder {
  const root: Folder = { name: '', path: '', folders: [], files: [] };

  for (const path of [...paths].sort()) {
    const names = path.split('/');
    const name = names.pop()!;
    let folder = root;
    for (const part of names) {
      let child = folder.folders.find((candidate) => candidate.name === part);
      if (!child) folder.folders.push((child = { name: part, path: `${folder.path}${part}/`, folders: [], files: [] }));
      folder = child;
    }
    const [, glyph, color] = GLYPHS.find(([pattern]) => pattern.test(name)) ?? [];
    if (name) folder.files.push({ name, path, glyph, color });
  }

  return root;
}

/** The folder a file or a folder is in: `src/app/` of `src/app/a.ts` and of `src/app/demo/`. */
const parentOf = (path: string) => path.replace(/[^/]+\/?$/, '');

/** The entry of the tree being named: a new one in `parent`, or the one at `path` being renamed. */
interface Naming {
  parent: string;
  folder: boolean;
  path?: string;
  invalid?: string;
}

/** Set before the one reload that puts the page under the service worker, so a browser that stays unisolated stops. */
const RELOADED = 'playground-reloaded';

/** Where the browser keeps the installed packages, gzipped to a fifth of their size, and the lock file they came from. */
const CACHE = 'playground';
const PACKAGES = '/playground/node_modules.tar.gz';
const LOCK = '/playground/package-lock.json';

/** The colors of the terminal: the text of the docs and, on a light page, colors that read on white. */
// The selection is the one of the editor: a quarter of the primary color of the docs over the page. The terminal mixes
// a translucent color with its own background, which is transparent black here, so the colors are opaque; its own
// selection is a dark gray that hides dark text.
const TERMINAL = {
  light: {
    foreground: '#3b3d41',
    selectionBackground: '#c6d7f8',
    selectionInactiveBackground: '#c6d7f8',
    black: '#24292f',
    red: '#cf222e',
    green: '#116329',
    yellow: '#9a6700',
    blue: '#0969da',
    magenta: '#8250df',
    cyan: '#1b7c83',
    white: '#6e7781',
    brightBlack: '#57606a',
    brightRed: '#a40e26',
    brightGreen: '#1a7f37',
    brightYellow: '#7d4e00',
    brightBlue: '#218bff',
    brightMagenta: '#a475f9',
    brightCyan: '#3192aa',
    brightWhite: '#8c959f',
  },
  dark: { foreground: '#d4d4d8', selectionBackground: '#323e55', selectionInactiveBackground: '#323e55' },
};

const ICONS = {
  chevron: 'M6 4l4 4-4 4',
  folder: 'M1.5 4.5a1 1 0 0 1 1-1h3L7 5h6.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z',
  file: 'M4.5 1.5h4l3 3v9a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM8.5 1.5v3h3',
  'new-file': 'M4.5 1.5h4l3 3v9a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM7.5 7.5v4M5.5 9.5h4',
  'new-folder':
    'M1.5 4.5a1 1 0 0 1 1-1h3L7 5h6.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1zM8 7.25v3.5M6.25 9h3.5',
  rename: 'M10.5 2.5l3 3-8 8-3.5.5.5-3.5z',
  delete: 'M2.5 4.5h11M6.5 4.5v-2h3v2M4 4.5l.5 9h7l.5-9M6.75 7v4M9.25 7v4',
};

@Component({
  selector: 'app-playground-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    <svg
      class="size-4 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true">
      <path [attr.d]="paths[name()]" />
    </svg>
  `,
})
export class PlaygroundIconComponent {
  readonly name = input.required<keyof typeof ICONS>();
  protected readonly paths = ICONS;
}

/**
 * `/playground?demo=<page>/<component>` runs a demo of the docs as an Angular project in the tab: its files in a tree
 * and an editor, the output of its programs in a terminal, and the application `ng serve` builds from them in a frame.
 * The project runs in a container of `@mimic-js/runtime`, in this page and on this origin. Changed files are kept in
 * the fragment of the address, so they survive a reload, live as long as the tab does, and travel with a copied link.
 */
@Component({
  selector: 'app-playground',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, PlaygroundIconComponent],
  host: {
    // The page fills the window under the navbar. Fixed, so nothing of the shell adds to its height: on a narrow
    // window it covers the row of section tabs the shell puts above a page.
    class:
      'fixed inset-x-0 top-(--ng-doc-navbar-height) bottom-0 flex bg-doc-base-0 text-sm text-doc-text max-md:flex-col',
    '[class.select-none]': 'resizing()',
  },
  template: `
    @if (paths().length) {
      <nav class="flex shrink-0 flex-col max-md:h-32 max-md:w-auto!" aria-label="Files" [style.width.px]="treeSize()">
        <header class="flex h-9 shrink-0 items-center border-b border-doc-border pr-2 pl-3">
          <span class="flex-1 text-xs font-semibold tracking-wider text-doc-muted uppercase">Files</span>
          <button
            type="button"
            aria-label="New file"
            title="New file"
            [class]="actionClass"
            (click)="create('', false)">
            <app-playground-icon name="new-file" />
          </button>
          <button
            type="button"
            aria-label="New folder"
            title="New folder"
            [class]="actionClass"
            (click)="create('', true)">
            <app-playground-icon name="new-folder" />
          </button>
        </header>
        <div class="min-h-0 flex-1 overflow-auto py-1">
          <ng-container *ngTemplateOutlet="tree; context: { $implicit: folder(), depth: 0 }" />
        </div>
      </nav>

      <div
        role="separator"
        tabindex="0"
        aria-orientation="vertical"
        aria-label="Width of the files"
        [class]="separatorClass + ' w-px cursor-col-resize after:-inset-x-1 after:inset-y-0'"
        [attr.aria-valuenow]="treeSize()"
        (pointerdown)="resize($event, treeSize, 'x', 1, 140, 480)"
        (keydown)="resize($event, treeSize, 'x', 1, 140, 480)"></div>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <section class="flex min-h-0 flex-1 flex-col" aria-label="Editor">
          <header class="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-doc-border pr-2 pl-3">
            <span class="truncate font-doc-mono text-xs text-doc-muted">{{ active() }}</span>
            <button
              type="button"
              class="cursor-pointer rounded-md border border-doc-border bg-transparent px-2 py-0.5 text-xs text-doc-text hover:bg-doc-base-1 focus-visible:outline-2 focus-visible:outline-doc-primary disabled:cursor-default disabled:opacity-50"
              title="Brings back the files of the demo"
              [disabled]="!changed()"
              (click)="reset()">
              Reset
            </button>
          </header>
          <div #editor class="min-h-0 flex-1"></div>
        </section>

        @if (terminalOpen()) {
          <div
            role="separator"
            tabindex="0"
            aria-orientation="horizontal"
            aria-label="Height of the terminal"
            [class]="separatorClass + ' h-px cursor-row-resize after:inset-x-0 after:-inset-y-1'"
            [attr.aria-valuenow]="terminalSize()"
            (pointerdown)="resize($event, terminalSize, 'y', -1, 80, 600)"
            (keydown)="resize($event, terminalSize, 'y', -1, 80, 600)"></div>
        }
        <section
          class="flex shrink-0 flex-col max-md:max-h-40"
          aria-label="Terminal"
          [class.border-t]="!terminalOpen()"
          [class.border-doc-border]="!terminalOpen()"
          [style.height.px]="terminalOpen() ? terminalSize() : null">
          <button
            type="button"
            class="flex h-8 shrink-0 cursor-pointer items-center gap-1 border-0 bg-transparent px-2 text-xs font-semibold tracking-wider text-doc-muted uppercase hover:text-doc-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-doc-primary"
            [attr.aria-expanded]="terminalOpen()"
            (click)="terminalOpen.set(!terminalOpen())">
            <span class="flex transition-transform" [class.rotate-90]="terminalOpen()">
              <app-playground-icon name="chevron" />
            </span>
            Terminal
          </button>
          <!-- Hidden, not removed: the terminal keeps what the programs wrote. -->
          <div
            #terminal
            class="min-h-0 flex-1 overflow-hidden pb-1 pl-3 [&_.xterm-viewport]:bg-transparent!"
            [class.hidden]="!terminalOpen()"></div>
        </section>
      </div>

      <div
        role="separator"
        tabindex="0"
        aria-orientation="vertical"
        aria-label="Width of the preview"
        [class]="separatorClass + ' w-px cursor-col-resize after:-inset-x-1 after:inset-y-0'"
        [attr.aria-valuenow]="previewSize()"
        (pointerdown)="resize($event, previewSize, 'x', -100 / element.clientWidth, 15, 70)"
        (keydown)="resize($event, previewSize, 'x', -100 / element.clientWidth, 15, 70)"></div>

      <section
        class="flex min-h-0 shrink-0 flex-col max-md:w-auto! max-md:flex-1 max-md:border-t max-md:border-doc-border"
        aria-label="Preview"
        [style.width.%]="previewSize()">
        @if (preview(); as src) {
          <!-- A frame under the pointer would take the moves of a separator being dragged. -->
          <iframe
            #frame
            class="size-full border-0"
            title="Preview"
            [class.pointer-events-none]="resizing()"
            [src]="src"
            (load)="themeFrame()"></iframe>
        } @else {
          <p class="m-auto px-6 text-center text-doc-muted" role="status">{{ status() }}</p>
        }
      </section>
    } @else {
      <div class="m-auto max-w-md px-6 text-center" role="status">
        <h1 class="mt-0 mb-2 text-2xl text-doc-heading">Playground</h1>
        <p class="m-0 text-base">{{ status() }}</p>
      </div>
    }

    <ng-template #tree let-folder let-depth="depth">
      @if (naming(); as pending) {
        @if (!pending.path && pending.parent === folder.path) {
          <ng-container *ngTemplateOutlet="name; context: { $implicit: '', depth: depth }" />
        }
      }

      @for (child of folder.folders; track child.path) {
        @if (naming()?.path === child.path) {
          <ng-container *ngTemplateOutlet="name; context: { $implicit: child.name, depth: depth }" />
        } @else {
          <div [class]="rowClass" [style.padding-left.px]="depth * 12 + 4">
            <button
              type="button"
              [class]="entryClass"
              [attr.aria-expanded]="open().has(child.path)"
              (click)="toggle(child.path)">
              <span class="flex text-doc-muted transition-transform" [class.rotate-90]="open().has(child.path)">
                <app-playground-icon name="chevron" />
              </span>
              <span class="flex text-doc-primary"><app-playground-icon name="folder" /></span>
              <span class="truncate">{{ child.name }}</span>
            </button>
            <button
              type="button"
              title="New file"
              [class]="rowActionClass"
              [attr.aria-label]="'New file in ' + child.name"
              (click)="create(child.path, false)">
              <app-playground-icon name="new-file" />
            </button>
            <button
              type="button"
              title="New folder"
              [class]="rowActionClass"
              [attr.aria-label]="'New folder in ' + child.name"
              (click)="create(child.path, true)">
              <app-playground-icon name="new-folder" />
            </button>
            <ng-container *ngTemplateOutlet="actions; context: { $implicit: child }" />
          </div>
        }
        @if (open().has(child.path)) {
          <ng-container *ngTemplateOutlet="tree; context: { $implicit: child, depth: depth + 1 }" />
        }
      }

      @for (file of folder.files; track file.path) {
        @if (naming()?.path === file.path) {
          <ng-container *ngTemplateOutlet="name; context: { $implicit: file.name, depth: depth }" />
        } @else {
          <div
            [class]="rowClass"
            [class.bg-doc-base-2]="file.path === active()"
            [class.text-doc-heading]="file.path === active()"
            [style.padding-left.px]="depth * 12 + 4">
            <button
              type="button"
              [class]="entryClass"
              [attr.aria-current]="file.path === active() ? 'true' : null"
              (click)="active.set(file.path)">
              @if (file.glyph) {
                <span
                  class="ml-4 w-5 shrink-0 text-center font-doc-mono text-[10px] leading-4 font-bold"
                  aria-hidden="true"
                  [class]="file.color">
                  {{ file.glyph }}
                </span>
              } @else {
                <span class="ml-4 flex w-5 shrink-0 justify-center text-doc-muted">
                  <app-playground-icon name="file" />
                </span>
              }
              <span class="truncate">{{ file.name }}</span>
            </button>
            <ng-container *ngTemplateOutlet="actions; context: { $implicit: file }" />
          </div>
        }
      }
    </ng-template>

    <ng-template #actions let-item>
      <button
        type="button"
        title="Rename"
        [class]="rowActionClass"
        [attr.aria-label]="'Rename ' + item.name"
        (click)="rename(item.path)">
        <app-playground-icon name="rename" />
      </button>
      <button
        type="button"
        title="Delete"
        [class]="rowActionClass"
        [attr.aria-label]="'Delete ' + item.name"
        (click)="remove(item.path)">
        <app-playground-icon name="delete" />
      </button>
    </ng-template>

    <ng-template #name let-value let-depth="depth">
      <div class="py-0.5 pr-2" [style.padding-left.px]="depth * 12 + 24">
        <input
          #field
          class="w-full rounded-sm border border-doc-primary bg-doc-base-0 px-1 py-0.5 text-sm text-doc-text outline-none aria-invalid:border-red-600"
          autocomplete="off"
          spellcheck="false"
          [attr.aria-label]="naming()?.folder ? 'Name of the folder' : 'Name of the file'"
          [attr.aria-invalid]="naming()?.invalid ? 'true' : null"
          [value]="value"
          (keydown.enter)="named(field.value)"
          (keydown.escape)="naming.set(null)"
          (blur)="named(field.value, true)" />
        @if (naming()?.invalid; as message) {
          <p class="m-0 pt-0.5 text-xs text-red-600 dark:text-red-400" role="alert">{{ message }}</p>
        }
      </div>
    </ng-template>
  `,
})
export class PlaygroundComponent {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly theme = injectDocsTheme();
  private readonly id = inject(ActivatedRoute).snapshot.queryParamMap.get('demo');
  protected readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private readonly editor = viewChild<ElementRef<HTMLElement>>('editor');
  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('frame');
  private readonly terminalHost = viewChild<ElementRef<HTMLElement>>('terminal');
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  protected readonly rowClass = 'group flex items-center pr-2 hover:bg-doc-base-1';
  protected readonly entryClass =
    'flex min-w-0 flex-1 cursor-pointer items-center gap-1 border-0 bg-transparent py-1 text-left text-sm text-inherit focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-doc-primary';
  protected readonly actionClass =
    'flex cursor-pointer rounded-sm border-0 bg-transparent p-0.5 text-doc-muted hover:bg-doc-base-3 hover:text-doc-text focus-visible:outline-2 focus-visible:outline-doc-primary';
  // In its row only while the row is hovered or holds the focus, so a name has the whole row otherwise; a touch screen
  // has no hover, so there it stays.
  protected readonly rowActionClass = `${this.actionClass} not-group-hover:not-group-focus-within:not-pointer-coarse:hidden`;
  // A line a pixel wide; its pseudo-element is the wider strip the pointer grabs.
  protected readonly separatorClass =
    'relative z-10 shrink-0 touch-none bg-doc-border after:absolute hover:bg-doc-primary focus-visible:bg-doc-primary focus-visible:outline-none max-md:hidden';

  /** The files of the demo as the docs have them, as they are now, and as the container has them. */
  private pristine: Record<string, string> = {};
  private files: Record<string, string> = {};
  private mounted: Record<string, string> = {};
  private entry = '';
  private container?: Mimic;
  private saving?: ReturnType<typeof setTimeout>;

  /** The paths of the files, and of the folders made here or left without files: those end with a slash. */
  protected readonly paths = signal<string[]>([]);
  protected readonly folder = computed(() => folderOf(this.paths()));
  /** The folders whose content the tree shows. */
  protected readonly open = signal(new Set<string>());
  protected readonly naming = signal<Naming | null>(null);
  /** The file in the editor. */
  protected readonly active = signal('');
  /** Whether any file differs from the demo of the docs. */
  protected readonly changed = signal(false);
  /** Changes when the files changed without the editor: it shows the active file again. */
  private readonly restored = signal(0);

  protected readonly treeSize = signal(240);
  /** A share of the width of the page, so the preview follows the window. */
  protected readonly previewSize = signal(42);
  protected readonly terminalSize = signal(180);
  protected readonly terminalOpen = signal(true);
  protected readonly resizing = signal(false);

  protected readonly status = signal('');
  private readonly terminal = signal<Terminal | undefined>(undefined);
  private fit?: FitAddon;
  /** The address of the dev server of the project, once it listens. */
  protected readonly preview = signal<SafeResourceUrl | null>(null);

  constructor() {
    // A server render has no container to start, and a page without a demo says so in the browser only.
    afterNextRender(() => {
      // A narrow window stacks the panels: there the terminal starts closed and leaves its height to the editor.
      this.terminalOpen.set(matchMedia('(min-width: 768px)').matches);
      void this.start().catch((error) => this.status.set(error?.message ?? String(error)));
    });

    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.saving);
      this.terminal()?.dispose();
      void this.container?.teardown();
    });

    // One editor per file and theme: opening another file or switching the theme builds it again.
    effect((onCleanup) => {
      const host = this.editor()?.nativeElement;
      const path = this.active();
      const dark = this.theme() === 'dark';
      this.restored();
      if (!host || !(path in this.files)) return;

      const view = new EditorView({
        parent: host,
        doc: this.files[path],
        extensions: [
          basicSetup,
          editorOf(path, dark),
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

    effect(() => {
      const terminal = this.terminal();
      if (terminal) terminal.options.theme = { background: '#00000000', ...TERMINAL[this.theme()] };
    });

    // The terminal fills its panel: it counts its columns and rows again whenever the panel changes its size.
    effect((onCleanup) => {
      const host = this.terminalHost()?.nativeElement;
      const terminal = this.terminal();
      if (!host || !terminal) return;

      terminal.open(host);
      const observer = new ResizeObserver(() => this.fit?.fit());
      observer.observe(host);
      onCleanup(() => observer.disconnect());
    });

    // The field of a name takes the focus, with the name selected up to its extension.
    effect(() => {
      const field = this.field()?.nativeElement;
      if (!field) return;
      field.focus();
      field.setSelectionRange(0, field.value.lastIndexOf('.') > 0 ? field.value.lastIndexOf('.') : field.value.length);
    });
  }

  /** The preview is a document of this origin, so the theme of the page is written straight into it. */
  protected themeFrame(): void {
    this.frame()?.nativeElement.contentDocument?.documentElement.setAttribute('data-vui-theme', this.theme());
  }

  /**
   * A separator dragged, or moved with the arrow keys of its axis. `scale` is what a pixel towards the end of the
   * axis adds to the size: negative for a panel that ends where the axis does.
   */
  protected resize(
    event: PointerEvent | KeyboardEvent,
    size: WritableSignal<number>,
    axis: 'x' | 'y',
    scale: number,
    min: number,
    max: number,
  ): void {
    const set = (value: number) => size.set(Math.round(Math.min(max, Math.max(min, value))));

    if (event instanceof KeyboardEvent) {
      const keys: Record<string, number> =
        axis === 'x' ? { ArrowLeft: -16, ArrowRight: 16 } : { ArrowUp: -16, ArrowDown: 16 };
      if (!keys[event.key]) return;
      event.preventDefault();
      set(size() + keys[event.key] * scale);

      return;
    }

    const separator = event.currentTarget as HTMLElement;
    const from = size();
    const start = axis === 'x' ? event.clientX : event.clientY;
    const move = (moved: PointerEvent) => set(from + ((axis === 'x' ? moved.clientX : moved.clientY) - start) * scale);
    separator.setPointerCapture(event.pointerId);
    separator.addEventListener('pointermove', move);
    this.resizing.set(true);
    separator.addEventListener(
      'lostpointercapture',
      () => {
        separator.removeEventListener('pointermove', move);
        this.resizing.set(false);
      },
      { once: true },
    );
  }

  protected toggle(folder: string): void {
    this.open.update(
      (open) => new Set(open.has(folder) ? [...open].filter((path) => path !== folder) : [...open, folder]),
    );
  }

  /** Asks for the name of a new file or folder of `parent`. */
  protected create(parent: string, folder: boolean): void {
    this.open.update((open) => new Set([...open, parent]));
    this.naming.set({ parent, folder });
  }

  protected rename(path: string): void {
    this.naming.set({ parent: parentOf(path), folder: path.endsWith('/'), path });
  }

  /** Takes the name typed for the entry being named. A name that cannot be used stays in its field, unless `final`. */
  protected named(value: string, final = false): void {
    const naming = this.naming();
    if (!naming) return;

    const name = value.trim();
    const from = naming.path;
    const to = naming.parent + name + (naming.folder ? '/' : '');
    const taken = this.paths().some(
      (path) => path === naming.parent + name || path.startsWith(`${naming.parent}${name}/`),
    );
    const invalid = !name
      ? 'A name is required.'
      : /[\\/]/.test(name)
        ? 'A name has no slashes.'
        : taken && to !== from
          ? `${name} already exists here.`
          : '';

    if (invalid || to === from) {
      this.naming.set(invalid && !final ? { ...naming, invalid } : null);

      return;
    }
    this.naming.set(null);

    if (!from) {
      if (naming.folder) this.open.update((open) => new Set([...open, to]));
      else this.files[to] = '';
      this.changeTree([...this.paths(), to], naming.folder ? this.active() : to);

      return;
    }

    // A file moves alone; a folder moves with everything in it.
    const moved = (path: string) =>
      (naming.folder ? path.startsWith(from) : path === from) ? to + path.slice(from.length) : path;
    this.files = Object.fromEntries(Object.entries(this.files).map(([path, code]) => [moved(path), code]));
    this.open.update((open) => new Set([...open].map(moved)));
    this.changeTree(this.paths().map(moved), moved(this.active()));
  }

  protected remove(path: string): void {
    if (!confirm(`Delete ${path}?`)) return;

    const removed = (candidate: string) => (path.endsWith('/') ? candidate.startsWith(path) : candidate === path);
    for (const file of Object.keys(this.files)) if (removed(file)) delete this.files[file];
    // The folder it was in stays in the tree, even when nothing is left in it.
    const paths = this.paths().filter((candidate) => !removed(candidate));
    this.changeTree(parentOf(path) ? [...paths, parentOf(path)] : paths, removed(this.active()) ? '' : this.active());
  }

  protected reset(): void {
    this.files = { ...this.pristine };
    this.naming.set(null);
    this.changeTree(Object.keys(this.files), this.active() in this.files ? this.active() : this.entry);
  }

  /** The tree after files or folders were added, moved or removed, with the file the editor shows now. */
  private changeTree(paths: string[], active: string): void {
    this.paths.set([...new Set(paths)]);
    this.active.set(active);
    this.restored.update((count) => count + 1);
    void this.save();
  }

  private edit(path: string, code: string): void {
    this.files[path] = code;
    clearTimeout(this.saving);
    // A pause in typing: the dev server rebuilds on every write.
    this.saving = setTimeout(() => void this.save(), 400);
  }

  /** Brings the container, where the dev server watches the files, and the address up to the files as they are. */
  private async save(): Promise<void> {
    const fs = this.container?.fs;
    if (fs) {
      for (const [path, code] of Object.entries(this.files)) {
        if (this.mounted[path] === code) continue;
        // Noted before the write: a save that starts meanwhile does not write the file again.
        const known = path in this.mounted;
        this.mounted[path] = code;
        if (!known && parentOf(path)) await fs.mkdir(parentOf(path), { recursive: true });
        await fs.writeFile(path, code);
      }
      for (const path of Object.keys(this.mounted)) {
        if (path in this.files) continue;
        delete this.mounted[path];
        await fs.rm(path, { force: true });
      }
    }

    // shortcut: a folder without files is not in the address, so a reload drops it; add it when someone misses it.
    const changes: Record<string, string | null> = {};
    for (const path of new Set([...Object.keys(this.pristine), ...Object.keys(this.files)])) {
      if (this.files[path] !== this.pristine[path]) changes[path] = this.files[path] ?? null;
    }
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
    this.files = { ...project.files };
    for (const [path, code] of Object.entries(changes)) {
      if (code === null) delete this.files[path];
      else this.files[path] = code;
    }
    this.entry = project.entry;
    this.changed.set(Object.keys(changes).length > 0);
    this.paths.set(Object.keys(this.files));
    // The files of the demo are in view; what every demo shares is one click away.
    const folders = Object.keys(this.files).map(parentOf);
    this.open.set(new Set(['src/', ...folders.filter((folder) => folder.startsWith('src/app/'))]));
    this.active.set(project.entry in this.files ? project.entry : '');

    const [{ Terminal }, { FitAddon }] = await Promise.all([
      import('@xterm/xterm'),
      import('@xterm/addon-fit'),
      import('@xterm/xterm/css/xterm.css'),
    ]);
    const terminal = new Terminal({
      // The programs end their lines with a line feed alone, and take no input.
      convertEol: true,
      disableStdin: true,
      allowTransparency: true,
      fontFamily: getComputedStyle(this.element).getPropertyValue('--ng-doc-code-font') || 'monospace',
      fontSize: 12,
      scrollback: 5000,
    });
    terminal.loadAddon((this.fit = new FitAddon()));
    this.terminal.set(terminal);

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

    const snapshot = { ...this.files };
    const tree = (folder: Folder): FileSystemTree =>
      Object.fromEntries([
        ...folder.folders.map((child) => [child.name, { directory: tree(child) }]),
        ...folder.files.map((file) => [file.name, { file: { contents: snapshot[file.path] } }]),
      ]);
    await container.fs.mount(tree(folderOf(Object.keys(snapshot))));
    this.mounted = snapshot;

    // The packages an earlier visit installed from the same lock file, whichever demo it ran: the installation that
    // follows finds them in place. A browser that keeps no cache installs them every time.
    const lock = this.pristine['package-lock.json'];
    const cache = await caches.open(CACHE).catch(() => undefined);
    const kept = (await (await cache?.match(LOCK))?.text()) === lock ? await cache!.match(PACKAGES) : undefined;
    if (kept) {
      this.status.set('Restoring the packages…');
      const packages = kept.body!.pipeThrough(new DecompressionStream('gzip'));
      await container.fs.mount(await new Response(packages).arrayBuffer(), { mountPoint: 'node_modules' });
    }

    // From here a change is written to the container; what changed while it started is written now.
    this.container = container;
    await this.save();

    container.endpoints.on('published', ({ url }) =>
      this.preview.set(this.sanitizer.bypassSecurityTrustResourceUrl(url)),
    );
    container.endpoints.on('unpublished', () => this.preview.set(null));

    this.status.set('Installing the packages…');
    if (await this.execute('npm', ['install', '--no-audit', '--no-fund'])) throw new Error('npm install failed.');

    // Kept for the next visit, unless they are the packages of an edited manifest.
    const manifest = ['package.json', 'package-lock.json'].every((path) => this.files[path] === this.pristine[path]);
    if (cache && !kept && manifest) {
      void container.fs
        .export('node_modules', { format: 'tar' })
        // The lock file goes last: packages half written are not taken for the packages of that lock file.
        .then(async (packages) => {
          await cache.delete(LOCK);
          const gzip = new Blob([packages as Uint8Array<ArrayBuffer>])
            .stream()
            .pipeThrough(new CompressionStream('gzip'));
          await cache.put(PACKAGES, new Response(gzip));
          await cache.put(LOCK, new Response(lock));
        })
        // No room for them in the browser: the next visit installs again.
        .catch(() => undefined);
    }

    this.status.set('Starting the dev server…');
    throw new Error(`The dev server stopped with code ${await this.execute('npm', ['start'])}.`);
  }

  /** Runs a program of the container with its output in the terminal; resolves with its exit code. */
  private async execute(command: string, args: string[]): Promise<number> {
    const terminal = this.terminal()!;
    const printed = () => new WritableStream<Uint8Array>({ write: (chunk) => terminal.write(chunk) });

    // Dim, with the cursor hidden: the terminal shows output and takes no input.
    terminal.write(`\x1b[?25l\x1b[2m$ ${command} ${args.join(' ')}\x1b[0m\n`);
    const process = await this.container!.spawn(command, args, {
      env: { FORCE_COLOR: '1', npm_config_color: 'always' },
    });
    void process.stdout.pipeTo(printed());
    void process.stderr.pipeTo(printed());

    return process.exit;
  }
}
