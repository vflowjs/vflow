import { Platform } from '@angular/cdk/platform';
import { Location } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  Renderer2,
  signal,
} from '@angular/core';
import { NgDocPageProcessor } from '@ng-doc/app/interfaces';
import { NgDocButtonIconComponent, NgDocTooltipDirective } from '@ng-doc/ui-kit';

/**
 * The button of a demo that opens it in the playground. In a pane it sits beside the fullscreen button of the pane,
 * and looks like it; a demo of `docs-demo` keeps its bar clear of both. A demo without a pane has no corner that is
 * free in every demo, so there the button is a row of its own above the demo, at the right. A phone has no room for
 * the playground, and no button; nor has Safari, where a build in the container fails (mimic-js/mimic#10).
 */
@Component({
  selector: 'app-playground-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgDocButtonIconComponent, NgDocTooltipDirective],
  host: {
    class: 'max-md:hidden',
    // Hidden until it is in the pane: where the page puts it, before the pane, it would push the pane down.
    '[class]': "pane() ? (placed() ? 'absolute top-2 right-11' : 'hidden') : 'flex justify-end'",
  },
  // A link that loads the page, not a router link: the playground has to be a document of its own, which the
  // service worker can isolate, and it keeps its container for as long as its tab lives.
  //
  // The block renders the link with the first change detection, after the processors of the page have run: the link
  // processor of NgDoc takes every `a` that exists by then for a link of the page's text.
  template: `@if (!safari && href(); as address) {
    <a
      ng-doc-button-icon
      target="_blank"
      data-umami-event="playground"
      aria-label="Open in playground"
      ngDocTooltip="Open in playground"
      [rounded]="false"
      [href]="address">
      <svg
        class="size-4 fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]"
        viewBox="0 0 24 24"
        aria-hidden="true">
        <path d="m18 16 4-4-4-4M6 8l-4 4 4 4M14.5 4l-5 16" />
      </svg>
    </a>
  }`,
})
export class PlaygroundLinkComponent {
  /** The name of the demo component in the `demos` of the page. */
  readonly componentName = input.required<string>();
  /** Whether the demo is shown in a pane, which has a fullscreen button to sit beside. */
  readonly pane = input(false);

  protected readonly placed = signal(false);
  /** Safari, and every browser of an iPhone or iPad, which are Safari inside. */
  protected readonly safari = inject(Platform).SAFARI;

  /** The address of a page is its folder in `categories/`, where the playground finds the files of the demo. */
  private readonly page = inject(Location)
    .path()
    .split(/[?#]/)[0]
    .replace(/^\/|\/$/g, '');

  protected readonly href = computed(() => `/playground?demo=${this.page}/${this.componentName()}`);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    // The pane, the next element of the page, has rendered its stage by now: the corner of the stage is where its
    // fullscreen button is.
    afterNextRender(() => {
      const stage = this.pane() && host.nextElementSibling?.querySelector('.ng-doc-demo-pane-stage');
      if (!stage) return;
      stage.append(host);
      this.placed.set(true);
    });
  }
}

/**
 * Puts the button before the demos of a page. It runs before the processors of NgDoc, which replace the element
 * that names the component.
 */
export const playgroundLinkProcessor: NgDocPageProcessor<PlaygroundLinkComponent> = {
  component: PlaygroundLinkComponent,
  // The carousel of the blog post is a set of demos of the docs site itself, with its router and theme service.
  // The tokens are a table to read, with nothing to run.
  selector:
    'ng-doc-demo-pane, ng-doc-demo:not([componentName="ApplicationsCarouselComponent"]):not([componentName="TokensDemoComponent"])',
  nodeToReplace: (element, injector) => {
    const anchor = injector.get(Renderer2).createElement('div');

    return element.parentNode?.insertBefore(anchor, element) ?? element;
  },
  extractOptions: (element) => ({
    inputs: {
      componentName: element.getAttribute('componentName') ?? '',
      pane: element.localName === 'ng-doc-demo-pane',
    },
  }),
};
