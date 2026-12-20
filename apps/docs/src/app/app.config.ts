import { provideHttpClient } from '@angular/common/http';
import { ApplicationConfig, provideZonelessChangeDetection } from '@angular/core';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import {
  NG_DOC_DEFAULT_PAGE_PROCESSORS,
  NG_DOC_DEFAULT_PAGE_SKELETON,
  NgDocDefaultSearchEngine,
  NgDocHighlighterService,
  provideMainPageProcessor,
  provideNgDocApp,
  providePageSkeleton,
  provideSearchEngine,
} from '@ng-doc/app';
import { NG_DOC_ROUTING, provideNgDocContext } from '@ng-doc/generated';
import { NG_REQUEST_BASE_PATH } from '@ng-doc/ui-kit/tokens';
import { playgroundLinkProcessor } from './playground/playground-link.component';
import { LazyHighlighterService } from './shell/lazy-highlighter.service';
import { SECTION_TABS } from './shell/sections';

export const appConfig: ApplicationConfig = {
  providers: [
    provideNgDocApp(),
    // After `provideNgDocApp`, which provides the highlighter it starts: the last provider is the one used.
    { provide: NgDocHighlighterService, useClass: LazyHighlighterService },
    provideNgDocContext(),
    provideSearchEngine(NgDocDefaultSearchEngine),
    providePageSkeleton(NG_DOC_DEFAULT_PAGE_SKELETON),
    // The link that opens a demo in the playground, before NgDoc replaces the element that names the demo.
    provideMainPageProcessor([playgroundLinkProcessor, ...NG_DOC_DEFAULT_PAGE_PROCESSORS]),
    provideHttpClient(),
    // NgDoc asks for its JSON with '/' on the server and '' in the browser: the URLs differ, so the browser misses the
    // response the prerender carried over, and the API list empties while it loads again. One base for both.
    { provide: NG_REQUEST_BASE_PATH, useValue: '/' },
    provideRouter(
      [
        {
          path: '',
          pathMatch: 'full',
          title: 'vflow — Angular libraries for node-based editors and diagrams',
          loadComponent: () => import('./landing/landing.component').then((m) => m.LandingComponent),
        },
        {
          path: 'showcase',
          title: 'Showcase — vflow',
          loadComponent: () => import('./showcase/showcase.component').then((m) => m.ShowcaseComponent),
        },
        {
          path: 'playground',
          title: 'Playground — vflow',
          loadComponent: () => import('./playground/playground.component').then((m) => m.PlaygroundComponent),
          // The page of the playground is cross-origin isolated, and a document stays so for as long as it lives: a
          // page the router opened in it would not show a picture of another site. So the next page loads anew. The
          // guard never answers: after a "no" the router writes the address it knows over the current one, and that
          // one has no fragment, which is where the edited code is kept for the way back.
          canDeactivate: [
            (_component, _route, _state, next) => (location.assign(next.url), new Promise<boolean>(() => {})),
          ],
        },
        // A section has no page of its own: its address opens the first page of the section.
        ...SECTION_TABS.filter((tab) => tab.id !== 'showcase').map((tab) => ({
          path: tab.id,
          pathMatch: 'full' as const,
          redirectTo: tab.link,
        })),
        ...NG_DOC_ROUTING,
        {
          path: '**',
          redirectTo: '',
        },
      ],
      withInMemoryScrolling({
        scrollPositionRestoration: 'enabled',
        anchorScrolling: 'enabled',
      }),
    ),
    provideZonelessChangeDetection(),
  ],
};
