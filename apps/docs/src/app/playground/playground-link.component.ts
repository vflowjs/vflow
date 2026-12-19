import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, Renderer2 } from '@angular/core';
import { NgDocPageProcessor } from '@ng-doc/app/interfaces';

/**
 * The link of a demo that opens it in the playground: a row of its own above the demo, at the right. Over the demo it
 * would cover what a demo puts in its corners: panels, a minimap, the fullscreen button of the pane. A phone has no
 * room for the playground, and no link.
 */
@Component({
  selector: 'app-playground-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex justify-end max-md:hidden' },
  // A link that loads the page, not a router link: the playground has to be a document of its own, which the
  // service worker can isolate, and it keeps its container for as long as its tab lives.
  //
  // The block renders the link with the first change detection, after the processors of the page have run: the link
  // processor of NgDoc takes every `a` that exists by then for a link of the page's text.
  template: `@if (href(); as address) {
    <a
      class="rounded-md px-1 py-1 text-xs font-medium text-doc-muted no-underline hover:text-doc-heading focus-visible:outline-2 focus-visible:outline-doc-primary"
      target="_blank"
      data-umami-event="playground"
      [href]="address">
      Open in playground ↗
    </a>
  }`,
})
export class PlaygroundLinkComponent {
  /** The name of the demo component in the `demos` of the page. */
  readonly componentName = input.required<string>();

  /** The address of a page is its folder in `categories/`, where the playground finds the files of the demo. */
  private readonly page = inject(Location)
    .path()
    .split(/[?#]/)[0]
    .replace(/^\/|\/$/g, '');

  protected readonly href = computed(() => `/playground?demo=${this.page}/${this.componentName()}`);
}

/**
 * Puts the link before every demo of a page. It runs before the processors of NgDoc, which replace the element
 * that names the component.
 */
export const playgroundLinkProcessor: NgDocPageProcessor<PlaygroundLinkComponent> = {
  component: PlaygroundLinkComponent,
  // The carousel of the blog post is a set of demos of the docs site itself, with its router and theme service.
  selector: 'ng-doc-demo-pane, ng-doc-demo:not([componentName="ApplicationsCarouselComponent"])',
  nodeToReplace: (element, injector) => {
    const anchor = injector.get(Renderer2).createElement('div');

    return element.parentNode?.insertBefore(anchor, element) ?? element;
  },
  extractOptions: (element) => ({ inputs: { componentName: element.getAttribute('componentName') ?? '' } }),
};
