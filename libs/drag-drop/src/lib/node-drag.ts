import { Injector, effect, signal } from '@angular/core';
import { Point } from 'ngx-vflow';
import { VxDropzone, VxNodeDraft, round } from './dropzone.directive';
import { Preview } from './preview';

/** One node on its way from the palette to a flow: moves its preview and drops it. */
export class NodeDrag {
  private readonly zone = signal<VxDropzone | null>(null);
  private pointer: Point = { x: 0, y: 0 };
  /** Top-left corner of the node in flow space while it is over a zone. */
  private corner: Point = { x: 0, y: 0 };
  private scaleAnimation: Animation | undefined;

  /** Follows the pointer, the zoom, pan and snap grid of the flow under it, and the size of the preview. */
  private readonly follow;
  /** An image or a lazy component may give the preview its size later. */
  private readonly resizeObserver = new ResizeObserver(() => this.update());

  /** `grab` is where the pointer holds the preview, as fractions of its size. */
  constructor(
    private readonly draft: VxNodeDraft & { id: string },
    private readonly preview: Preview,
    private readonly grab: Point,
    injector: Injector,
  ) {
    this.follow = effect(() => this.update(), { injector });
    this.resizeObserver.observe(preview.element);
  }

  public moveTo(pointer: Point, zone: VxDropzone | null): void {
    const entered = zone !== this.zone();
    const { scale } = this.preview.element.style;
    this.pointer = pointer;
    this.zone.set(zone);
    this.update();

    // Only the way in and out is animated; a zoom of the flow is followed as it is.
    if (entered && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      this.scaleAnimation = this.preview.element.animate([{ scale, offset: 0 }], { duration: 120, easing: 'ease-out' });
  }

  /** Hands the node to the zone under the preview and leaves the preview there until the node is shown. */
  public async drop(): Promise<void> {
    const zone = this.zone();
    if (zone) {
      // From here on the preview stands still, whatever the application does with the viewport.
      this.stopFollowing();
      this.scaleAnimation?.cancel();
      zone.receive(this.draft, this.corner, this.pointer);
      await zone.shown(this.draft.id);
    }
    this.destroy();
  }

  /** Drops the node in the middle of the flow, beside the nodes that were put there before. */
  public dropInCenter(zone: VxDropzone): void {
    const { left, top, width, height } = zone.element.getBoundingClientRect();
    this.zone.set(zone);
    this.pointer = { x: left + width / 2, y: top + height / 2 };
    this.update();
    while (zone.isTaken(this.corner)) {
      this.pointer = { x: this.pointer.x + 24, y: this.pointer.y + 24 };
      this.update();
    }
    zone.receive(this.draft, this.corner);
    this.destroy();
  }

  public destroy(): void {
    this.stopFollowing();
    this.preview.destroy();
  }

  private stopFollowing(): void {
    this.follow.destroy();
    this.resizeObserver.disconnect();
  }

  /** Puts the preview under the pointer; over a flow, exactly where the node would be. */
  private update(): void {
    const { element } = this.preview;
    const flow = this.zone()?.flow;
    // The part of the preview under the pointer. Unscaled, so in flow units too.
    const grab = {
      x: this.grab.x * element.offsetWidth,
      y: this.grab.y * element.offsetHeight,
    };

    let held = this.pointer;
    if (flow) {
      const { x, y } = flow.clientToFlowPosition(held);
      const [gridX, gridY] = flow.settings.snapGrid();
      this.corner = {
        x: round(align(x - grab.x, gridX)),
        y: round(align(y - grab.y, gridY)),
      };
      held = flow.flowToClientPosition({
        x: this.corner.x + grab.x,
        y: this.corner.y + grab.y,
      });
    }

    // Scaled around the held part, so that it stays there through the animation.
    element.style.transformOrigin = `${grab.x}px ${grab.y}px`;
    element.style.translate = `${held.x - grab.x}px ${held.y - grab.y}px`;
    element.style.scale = `${flow?.viewport().zoom ?? 1}`;
  }
}

/** The snap of a node drag in the flow, so a dropped node lies on the cells a dragged one does. */
function align(value: number, step: number): number {
  return step > 1 ? Math.ceil(value / step) * step : value;
}
