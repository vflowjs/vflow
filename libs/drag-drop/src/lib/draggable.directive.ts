import {
  DestroyRef,
  Directive,
  ElementRef,
  Injector,
  TemplateRef,
  ViewContainerRef,
  booleanAttribute,
  inject,
  input,
  signal,
} from '@angular/core';
import { Point } from 'ngx-vflow';
import { DropzoneRegistry } from './dropzone-registry.service';
import { VxDropzone, type NodeDraft } from './dropzone.directive';
import { NodeDrag } from './node-drag';
import { createPreview } from './preview';

/** Creates the draft of each new node anew, for data of its own. */
export type NodeFactory<T = any> = () => NodeDraft<T>;

/** Distance in CSS pixels within which a press is still a click, as on a node of the flow. */
const DRAG_THRESHOLD = 3;

/** Controls inside the element that keep their clicks. */
const CONTROLS = 'a, button, input, label, select, summary, textarea, [contenteditable]';

/**
 * Makes an element, such as an item of a palette, a source of new nodes: drag it onto a flow with `vxDropzone`. The
 * element stays where it is. What follows the pointer is a copy of it, or the `[vxDragPreview]` template, which
 * takes the zoom of the flow over the canvas. Escape cancels a drag. The element is also a button: Enter or Space, and
 * with {@link vxPlaceOnClick} a click, places the node in the middle of the flow, and so does {@link place} from code.
 *
 * ```html
 * <div [vxDraggable]="{ component: DatabaseNode, data: { text: 'Database' } }">Database</div>
 * ```
 */
@Directive({
  selector: '[vxDraggable]',
  exportAs: 'vxDraggable',
  host: {
    role: 'button',
    '[attr.tabindex]': 'vxDraggable() ? 0 : null',
    '[attr.aria-disabled]': 'vxDraggable() ? null : true',
    '[attr.data-vx-dragging]': "drag() ? '' : null",
    '[style.cursor]': "vxDraggable() ? (drag() ? 'grabbing' : 'grab') : null",
    '[style.touch-action]': "vxDraggable() ? 'none' : null",
    '[style.user-select]': "vxDraggable() ? 'none' : null",
    '(pointerdown)': 'press($event)',
    // The browser's own drag of a link or an image inside would take the pointer.
    '(dragstart)': '$event.preventDefault()',
    '(click)': 'placeByClick($event)',
    '(keydown.enter)': 'placeByKey($event)',
    '(keydown.space)': 'placeByKey($event)',
  },
})
export class VxDraggable {
  private readonly registry = inject(DropzoneRegistry);
  /** The zone of the flow the element is in, such as a palette in a `vPanel`. */
  private readonly ownZone = inject(VxDropzone, { optional: true });
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly viewContainer = inject(ViewContainerRef);
  private readonly injector = inject(Injector);

  /** The node to create, or a function that describes it for each drag; `null` turns dragging off. */
  public readonly vxDraggable = input.required<NodeDraft | NodeFactory | null>();

  /**
   * Draws the preview instead of a copy of the element; its context is the draft. The top-left corner of the preview
   * becomes the corner of the node, so give it the size of the node.
   */
  public readonly vxDragPreview = input<TemplateRef<{ $implicit: any }> | null>(null);

  /**
   * Whether a click places the node in the middle of the flow, as Enter and Space do. Off by default; turn it on for
   * people who cannot drag, unless a click does something else.
   */
  public readonly vxPlaceOnClick = input(false, { transform: booleanAttribute });

  /** Removes the listeners of the press being followed; `null` between presses. */
  private gesture: AbortController | null = null;
  /** The drag of that press: from the move beyond the threshold to the drop or the cancellation. */
  protected readonly drag = signal<NodeDrag | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.endPress());
  }

  /**
   * Places the node in the middle of the flow without a drag, for example from a button of its own. It is the flow the
   * element is in, or else the first visible one on the page.
   */
  public place(): void {
    const zone = this.ownZone ?? this.registry.firstVisible();
    if (zone) this.createDrag({ x: 0.5, y: 0.5 })?.dropInCenter(zone);
  }

  protected press(press: PointerEvent): void {
    if (this.gesture || !this.vxDraggable() || press.button !== 0 || press.ctrlKey) return;
    // A palette inside a flow must not pan it.
    press.stopPropagation();

    const view = this.element.ownerDocument.defaultView!;
    this.gesture = new AbortController();
    const { signal } = this.gesture;
    const follow = (type: 'pointermove' | 'pointerup' | 'pointercancel', handle: (event: PointerEvent) => void) =>
      view.addEventListener(type, (event) => event.pointerId === press.pointerId && handle(event), {
        capture: true,
        signal,
      });
    let dragged = false;

    follow('pointermove', (event) => {
      // The button was released where the page could not see it.
      if (event.pointerType === 'mouse' && !event.buttons) return this.endPress();
      const distance = Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY);
      if (!dragged && distance > DRAG_THRESHOLD) {
        dragged = true;
        this.startDrag(press);
      }
      this.moveTo(event);
    });
    follow('pointerup', (event) => {
      this.moveTo(event);
      void this.drag()?.drop();
      this.drag.set(null);
      this.endPress();
      // Also after Escape: the click would be one more node from `place()`.
      if (dragged) suppressNextClick(view);
    });
    follow('pointercancel', () => this.endPress());
    // The press goes on without the drag, up to its release.
    view.addEventListener('blur', () => this.cancelDrag(), { signal });
    view.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || !this.drag()) return;
        // The key belongs to the drag, not to a dialog around the palette.
        event.preventDefault();
        event.stopPropagation();
        this.cancelDrag();
      },
      { capture: true, signal },
    );
  }

  protected placeByClick(event: Event): void {
    if (!this.vxPlaceOnClick()) return;
    const control = (event.target as Element).closest(CONTROLS);
    if (control && control !== this.element && this.element.contains(control)) return;
    this.place();
  }

  protected placeByKey(event: Event): void {
    // Not the key of a control inside the element.
    if (event.target !== this.element || !this.vxDraggable()) return;
    // A native button turns its keys into clicks itself.
    if (this.vxPlaceOnClick() && this.element.matches('button')) return;
    // Space would scroll the palette, and Enter would click a link.
    event.preventDefault();
    if (!(event as KeyboardEvent).repeat) this.place();
  }

  private startDrag(press: PointerEvent): void {
    const { left, top, width, height } = this.element.getBoundingClientRect();
    this.drag.set(
      this.createDrag({
        x: (press.clientX - left) / width,
        y: (press.clientY - top) / height,
      }),
    );
    try {
      // The drag goes on over an iframe and outside the window; the browser releases the pointer with the button.
      this.element.setPointerCapture(press.pointerId);
    } catch {
      // A synthetic pointer cannot be captured.
    }
  }

  private moveTo({ clientX: x, clientY: y }: PointerEvent): void {
    this.drag()?.moveTo({ x, y }, this.registry.at({ x, y }));
  }

  private cancelDrag(): void {
    this.drag()?.destroy();
    this.drag.set(null);
  }

  private endPress(): void {
    this.cancelDrag();
    this.gesture?.abort();
    this.gesture = null;
  }

  private createDrag(grab: Point): NodeDrag | null {
    const node = this.vxDraggable();
    if (!node) return null;

    const draft: NodeDraft = typeof node === 'function' ? node() : node;
    const identified = { ...draft, id: draft.id ?? createId() };
    const preview = createPreview(this.element, this.vxDragPreview(), identified, this.viewContainer);
    return new NodeDrag(identified, preview, grab, this.injector);
  }
}

/** Random, 128 bits. `crypto.randomUUID()` does not exist on a page served over plain HTTP. */
function createId(): string {
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

/** Swallows the click the browser dispatches after a mouse drag. */
function suppressNextClick(view: Window): void {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  view.addEventListener('click', swallow, true);
  setTimeout(() => view.removeEventListener('click', swallow, true));
}
