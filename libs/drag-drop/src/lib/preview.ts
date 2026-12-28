import { TemplateRef, ViewContainerRef } from '@angular/core';

const PREVIEW_STYLE: Partial<CSSStyleDeclaration> = {
  // The top layer keeps the preview out of clipping and transformed ancestors; the rest resets the browser's popover.
  position: 'fixed',
  inset: '0 auto auto 0',
  width: 'max-content',
  margin: '0',
  padding: '0',
  border: '0',
  overflow: 'visible',
  background: 'none',
  color: 'inherit',
  pointerEvents: 'none',
  scale: '1',
};

export interface Preview {
  element: HTMLElement;
  destroy(): void;
}

/** Shows the preview of a node next to the palette item: the template with the draft, or a copy of the item. */
export function createPreview(
  source: HTMLElement,
  template: TemplateRef<unknown> | null,
  draft: unknown,
  viewContainer: ViewContainerRef,
): Preview {
  const element = source.ownerDocument.createElement('div');
  element.popover = 'manual';
  element.inert = true;
  element.setAttribute('data-vx-drag-preview', '');
  Object.assign(element.style, PREVIEW_STYLE);

  const view = template && viewContainer.createEmbeddedView(template, { $implicit: draft });
  element.append(...(view ? view.rootNodes : [copy(source)]));
  view?.detectChanges();
  // Next to the element it gets the styles and the CSS variables of the palette.
  source.after(element);
  element.showPopover?.();

  return {
    element,
    destroy: () => {
      view?.destroy();
      element.remove();
    },
  };
}

/** A copy of the element in the size it has in the palette. */
function copy(source: HTMLElement): HTMLElement {
  const element = source.cloneNode(true) as HTMLElement;
  for (const part of [element, ...Array.from(element.querySelectorAll('[id]'))]) part.removeAttribute('id');
  Object.assign(element.style, {
    boxSizing: 'border-box',
    width: `${source.offsetWidth}px`,
    height: `${source.offsetHeight}px`,
    margin: '0',
    // Still the containing block of what is positioned inside.
    position: 'relative',
    inset: 'auto',
  });
  return element;
}
