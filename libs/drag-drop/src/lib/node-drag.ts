import { EffectRef, Injector, TemplateRef, ViewContainerRef, effect, signal, untracked } from '@angular/core';
import { Point, createNode } from 'ngx-vflow';
import type { VxNodeDraft } from './draggable.directive';
import type { VxDropzone } from './dropzone.directive';

export interface NodeDragOptions {
  draft: VxNodeDraft & { id: string };
  /** The element being dragged; the preview is a copy of it when there is no template. */
  source: HTMLElement;
  template: TemplateRef<unknown> | null;
  viewContainer: ViewContainerRef;
  injector: Injector;
  /** Where the pointer holds the preview, as fractions of its size. */
  grab: Point;
  /** Finds the zone at a client position. */
  zoneAt: (point: Point) => VxDropzone | null;
}

/** Frames to wait for a dropped node to be shown. */
const MAX_FRAMES = 60;

const PREVIEW_STYLE: Partial<CSSStyleDeclaration> = {
  // The top layer keeps the preview out of clipping and transformed ancestors; the rest resets the browser's popover.
  position: 'fixed',
  inset: '0 auto auto 0',
  width: 'max-content',
  height: 'auto',
  maxWidth: 'none',
  maxHeight: 'none',
  margin: '0',
  padding: '0',
  border: '0',
  overflow: 'visible',
  background: 'none',
  color: 'inherit',
  pointerEvents: 'none',
};

/** One node on its way from the palette to a flow: its preview and the place it is dropped at. */
export class NodeDrag {
  private readonly zone = signal<VxDropzone | null>(null);
  private readonly preview: HTMLElement;
  private readonly destroyContent: () => void;
  private readonly followViewport: EffectRef;
  private readonly resizeObserver: ResizeObserver;
  private point: Point = { x: 0, y: 0 };
  private scale = 1;
  private scaleAnimation: Animation | undefined;
  private destroyed = false;
  /** Top-left corner of the node in flow space while it is over a zone. */
  private origin: Point = { x: 0, y: 0 };

  constructor(private readonly options: NodeDragOptions) {
    const { source, template, viewContainer, draft, injector } = options;
    this.preview = source.ownerDocument.createElement('div');
    this.preview.popover = 'manual';
    this.preview.inert = true;
    this.preview.setAttribute('data-vx-drag-preview', '');
    Object.assign(this.preview.style, PREVIEW_STYLE);

    if (template) {
      const view = viewContainer.createEmbeddedView(template, { $implicit: draft });
      this.preview.append(...view.rootNodes);
      view.detectChanges();
      this.destroyContent = () => view.destroy();
    } else {
      this.preview.append(copy(source));
      this.destroyContent = () => {};
    }
    // Next to the element it gets the styles and the CSS variables of the palette.
    source.after(this.preview);
    this.preview.showPopover?.();

    // An image or a lazy component may give the preview its size later.
    this.resizeObserver = new ResizeObserver(() => this.update());
    this.resizeObserver.observe(this.preview);
    // The wheel zooms and pans the flow under a still pointer.
    this.followViewport = effect(
      () => {
        this.zone()?.flow.viewport();
        untracked(() => this.update());
      },
      { injector, manualCleanup: true },
    );
  }

  public moveTo(point: Point): void {
    if (this.destroyed) return;
    this.point = point;
    this.enter(this.options.zoneAt(point));
    this.update();
  }

  /** Reports the node to the zone under the preview and leaves the preview there until the node is shown. */
  public async drop(intoParent = true): Promise<void> {
    const zone = this.zone();
    if (!zone || this.destroyed) return this.destroy();

    // From here on the preview stands still, whatever the application does with the viewport.
    this.stopFollowing();
    this.scaleAnimation?.cancel();
    const { draft } = this.options;
    const parent = intoParent ? this.findParent(zone) : null;
    zone.vxDrop.emit({
      node: createNode<unknown>({
        ...draft,
        point: parent ? round({ x: this.origin.x - parent.origin.x, y: this.origin.y - parent.origin.y }) : this.origin,
        parentId: parent?.id ?? null,
      }),
    });

    for (let frame = 0; frame < MAX_FRAMES; frame++) {
      await nextFrame();
      const added = untracked(zone.flow.nodes).some(({ id }) => id === draft.id);
      // The array reaches the flow with the change detection that follows the event.
      if (!added && frame > 0) break;
      if (added && isShown(zone, draft.id)) break;
    }
    this.destroy();
  }

  /**
   * Drops the node in the middle of the flow, beside the nodes that were put there before. Nobody pointed at a parent,
   * so it gets none, whatever lies there.
   */
  public async dropInCenter(zone: VxDropzone): Promise<void> {
    const { left, top, width, height } = zone.element.getBoundingClientRect();
    this.preview.style.visibility = 'hidden';
    this.point = { x: left + width / 2, y: top + height / 2 };
    this.zone.set(zone);
    this.update();

    const taken = zone.flow.nodes().map((node) => node.point());
    while (taken.some(({ x, y }) => Math.hypot(x - this.origin.x, y - this.origin.y) < 1)) {
      this.point = { x: this.point.x + 24, y: this.point.y + 24 };
      this.update();
    }
    await this.drop(false);
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopFollowing();
    this.destroyContent();
    this.preview.remove();
  }

  private stopFollowing(): void {
    this.followViewport.destroy();
    this.resizeObserver.disconnect();
  }

  private enter(zone: VxDropzone | null): void {
    if (zone === this.zone()) return;
    this.zone.set(zone);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Only the way in and out is animated; a zoom of the flow is followed as it is.
    this.scaleAnimation = this.preview.animate(
      [{ scale: this.scale }, { scale: untracked(() => zone?.flow.viewport().zoom) ?? 1 }],
      { duration: 120, easing: 'ease-out' },
    );
  }

  /**
   * Puts the preview under the pointer. Over a flow it has the zoom of the flow and stands exactly where the node
   * would be, on the snap grid too; elsewhere it has its own size.
   */
  private update(): void {
    const flow = this.zone()?.flow;
    this.scale = flow ? flow.viewport().zoom : 1;
    const grab = {
      x: this.options.grab.x * this.preview.offsetWidth,
      y: this.options.grab.y * this.preview.offsetHeight,
    };

    let corner: Point = { x: this.point.x - grab.x * this.scale, y: this.point.y - grab.y * this.scale };
    if (flow) {
      const [gridX, gridY] = flow.settings.snapGrid();
      const origin = flow.clientToFlowPosition(corner);
      this.origin = round({ x: align(origin.x, gridX), y: align(origin.y, gridY) });
      corner = flow.flowToClientPosition(this.origin);
    }

    const { style } = this.preview;
    // Scaled around the point under the pointer, so that it stays there through the animation.
    style.transformOrigin = `${grab.x}px ${grab.y}px`;
    style.translate = `${corner.x - grab.x * (1 - this.scale)}px ${corner.y - grab.y * (1 - this.scale)}px`;
    style.scale = `${this.scale}`;
  }

  /** The topmost node under the pointer that takes children, with its flow-space origin. */
  private findParent({ flow, vxDropParent }: VxDropzone): { id: string; origin: Point } | null {
    const pointer = flow.clientToFlowPosition(this.point);
    const parent = flow.getNodesAtPoint(pointer).find(({ node }) => vxDropParent()(node));
    if (!parent) return null;

    const { node, nodeSpacePoint } = parent;
    return { id: node.id, origin: { x: pointer.x - nodeSpacePoint.x, y: pointer.y - nodeSpacePoint.y } };
  }
}

/** The node has its measured place in the flow. The flow marks a node that has not with `data-v-pending`. */
function isShown({ element }: VxDropzone, id: string): boolean {
  return !!element.querySelector(`[data-v-root] [data-v-node="${CSS.escape(id)}"]:not([data-v-pending])`);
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

/** The snap of a node drag in the flow, so a dropped node lies on the cells a dragged one does. */
function align(value: number, step: number): number {
  return step > 1 ? Math.ceil(value / step) * step : value;
}

/** To hundredths, as the flow stores the points of a drag. */
function round({ x, y }: Point): Point {
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
}

function nextFrame(): Promise<unknown> {
  return new Promise(requestAnimationFrame);
}
