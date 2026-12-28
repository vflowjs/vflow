import {
  DestroyRef,
  Directive,
  ElementRef,
  Injector,
  TemplateRef,
  ViewContainerRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { Point, StaticNode } from 'ngx-vflow';
import { DropzoneRegistry } from './dropzone-registry.service';
import { NodeDrag } from './node-drag';

/** A node without what the drop decides: its id, its point and its parent. */
export type VxNodeDraft<T = any> = Omit<StaticNode<T>, 'id' | 'point' | 'parentId'>;

/** Creates the draft of each drag anew, for data of its own; it may also choose the id of the node. */
export type VxNodeFactory<T = any> = () => VxNodeDraft<T> & { id?: string };

/** Distance in CSS pixels within which a press is still a click, as on a node of the flow. */
const DRAG_THRESHOLD = 3;

/**
 * Makes an element, such as an item of a palette, a source of new nodes: drag it onto a flow with `vxDropzone`. The
 * element stays where it is. What follows the pointer is a copy of it, or the `[vxDragPreview]` template, which
 * takes the zoom of the flow over the canvas. Enter on the focused element places the node in the middle of the flow, and so does
 * {@link place} from code; Escape cancels a drag.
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
    '[attr.data-vx-dragging]': "dragging() ? '' : null",
    '[style.cursor]': "vxDraggable() ? (dragging() ? 'grabbing' : 'grab') : null",
    '[style.touch-action]': "vxDraggable() ? 'none' : null",
    '[style.user-select]': "vxDraggable() ? 'none' : null",
    '(pointerdown)': 'press($event)',
    // The browser's own drag of a link or an image inside would take the pointer.
    '(dragstart)': '$event.preventDefault()',
    '(keydown.enter)': 'placeByKey($event)',
  },
})
export class VxDraggable {
  private readonly registry = inject(DropzoneRegistry);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly viewContainer = inject(ViewContainerRef);
  private readonly injector = inject(Injector);

  /** The node to create, or a function that describes it for each drag; `null` turns dragging off. */
  public readonly vxDraggable = input.required<VxNodeDraft | VxNodeFactory | null>();

  /**
   * Draws the preview instead of a copy of the element; its context is the draft. The top-left corner of the preview
   * becomes the corner of the node, so give it the size of the node.
   */
  public readonly vxDragPreview = input<TemplateRef<{ $implicit: any }> | null>(null);

  /** Whether the element is being dragged; also the `data-vx-dragging` attribute. */
  protected readonly dragging = signal(false);

  /** Removes the listeners of the press being followed; `null` between presses. */
  private gesture: AbortController | null = null;
  /** The drag of that press, once it moved beyond the threshold. */
  private drag: NodeDrag | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel());
  }

  /** Places the node in the middle of the flow without a drag, for example on a click. */
  public place(): void {
    const zone = this.registry.first();
    if (zone) void this.createDrag({ x: 0.5, y: 0.5 })?.dropInCenter(zone);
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

    follow('pointermove', (event) => {
      // The button was released where the page could not see it.
      if (event.pointerType === 'mouse' && !event.buttons) return this.cancel();
      const distance = Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY);
      if (!this.drag && distance > DRAG_THRESHOLD) this.start(press);
      this.drag?.moveTo({ x: event.clientX, y: event.clientY });
    });
    follow('pointerup', (event) => {
      const drag = this.drag;
      this.stop();
      if (!drag) return;
      drag.moveTo({ x: event.clientX, y: event.clientY });
      void drag.drop();
      suppressNextClick(view);
    });
    follow('pointercancel', () => this.cancel());
    view.addEventListener('blur', () => this.cancel(), { signal });
    view.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || !this.drag) return;
        // The key belongs to the drag, not to a dialog around the palette.
        event.preventDefault();
        event.stopPropagation();
        this.cancel();
      },
      { capture: true, signal },
    );
  }

  protected placeByKey(event: Event): void {
    // Not the key of a control inside the element.
    if (event.target !== this.element || !this.vxDraggable()) return;
    event.preventDefault();
    this.place();
  }

  private start(press: PointerEvent): void {
    const { left, top, width, height } = this.element.getBoundingClientRect();
    this.drag = this.createDrag({ x: (press.clientX - left) / width, y: (press.clientY - top) / height });
    if (!this.drag) return;

    this.dragging.set(true);
    try {
      // The drag goes on over an iframe and outside the window.
      this.element.setPointerCapture(press.pointerId);
      this.gesture?.signal.addEventListener('abort', () => {
        if (this.element.hasPointerCapture(press.pointerId)) this.element.releasePointerCapture(press.pointerId);
      });
    } catch {
      // A synthetic pointer cannot be captured.
    }
  }

  private cancel(): void {
    this.drag?.destroy();
    this.stop();
  }

  private stop(): void {
    this.gesture?.abort();
    this.gesture = null;
    this.drag = null;
    this.dragging.set(false);
  }

  private createDrag(grab: Point): NodeDrag | null {
    const node = this.vxDraggable();
    if (!node) return null;

    const draft: ReturnType<VxNodeFactory> = typeof node === 'function' ? node() : node;
    return new NodeDrag({
      draft: { ...draft, id: draft.id ?? createId() },
      source: this.element,
      template: this.vxDragPreview(),
      viewContainer: this.viewContainer,
      injector: this.injector,
      grab,
      zoneAt: (point) => this.registry.at(point),
    });
  }
}

/** Random, 128 bits. `crypto.randomUUID()` does not exist on a page served over plain HTTP. */
function createId(): string {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16).padStart(8, '0')).join('');
}

/** Swallows the click the browser dispatches after a mouse drag: it would be one more node from `place()`. */
function suppressNextClick(view: Window): void {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  view.addEventListener('click', swallow, true);
  setTimeout(() => view.removeEventListener('click', swallow, true));
}
