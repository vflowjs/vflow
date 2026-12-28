import { DestroyRef, Directive, ElementRef, inject, input, output } from '@angular/core';
import { Node, NodeWithDefaults, Point, StaticNode, VflowComponent, createNode } from 'ngx-vflow';
import { DropzoneRegistry } from './dropzone-registry.service';

/** A node without what the drop decides: its id, its point and its parent. */
export type VxNodeDraft<T = any> = Omit<StaticNode<T>, 'id' | 'point' | 'parentId'>;

/** Frames to wait for a dropped node to be shown. */
const MAX_FRAMES = 60;

/** Payload of `(vxDrop)`. */
export interface VxDropEvent {
  /**
   * The new node, ready for the `nodes` array: with an id, the point it was dropped at and, over a node accepted by
   * `vxDropParent`, its parent. Its data has the type of the dragged draft, which a template cannot carry over.
   */
  node: NodeWithDefaults<any>;
}

/**
 * Accepts the nodes dragged from `[vxDraggable]` elements. The flow does not add the node: the application does, in
 * `(vxDrop)`. The preview stays in place until the node is shown; if the application adds no node, it goes away.
 *
 * ```html
 * <vflow vxDropzone [nodes]="nodes()" (vxDrop)="add($event)" />
 * ```
 */
@Directive({ selector: 'vflow[vxDropzone]' })
export class VxDropzone {
  /** Which nodes take a node dropped on them as a child, such as groups; none by default. */
  public readonly vxDropParent = input<(node: Node<any>) => boolean>(() => false);

  /** A node was dropped on the canvas, or placed there from the keyboard. */
  public readonly vxDrop = output<VxDropEvent>();

  /** @internal */
  public readonly flow: VflowComponent = inject(VflowComponent);
  /** @internal */
  public readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    inject(DestroyRef).onDestroy(inject(DropzoneRegistry).add(this));
  }

  /**
   * Reports the node with its corner at a flow-space point. Its parent is the topmost node under the client position
   * `pointer` that takes children; without one, nobody pointed at a parent.
   * @internal
   */
  public receive(draft: VxNodeDraft & { id: string }, corner: Point, pointer?: Point): void {
    const inFlow = pointer && this.flow.clientToFlowPosition(pointer);
    const parent = inFlow && this.flow.getNodesAtPoint(inFlow).find(({ node }) => this.vxDropParent()(node));
    // Both ends of the vector from the pointer to the corner are the same in the space of the parent.
    const point = parent
      ? {
          x: round(parent.nodeSpacePoint.x + corner.x - inFlow.x),
          y: round(parent.nodeSpacePoint.y + corner.y - inFlow.y),
        }
      : corner;
    this.vxDrop.emit({
      node: createNode<unknown>({
        ...draft,
        point,
        parentId: parent?.node.id ?? null,
      }),
    });
  }

  /** @internal A node already has its corner at this point. */
  public isTaken({ x, y }: Point): boolean {
    return this.flow.nodes().some((node) => Math.hypot(node.point().x - x, node.point().y - y) < 1);
  }

  /** @internal Settles when the node is shown, or when the application did not add it. */
  public async shown(id: string): Promise<void> {
    // The flow marks a node without its measured place with `data-v-pending`, and a lazy component is empty at first.
    const selector = `[data-v-root] [data-v-node="${CSS.escape(id)}"]:not([data-v-pending])`;
    // The array reaches the flow with the change detection that follows the event.
    await nextFrame();
    for (
      let frame = 0;
      frame < MAX_FRAMES && !this.element.querySelector<HTMLElement>(selector)?.offsetWidth;
      frame++
    ) {
      await nextFrame();
      if (!this.flow.nodes().some((node) => node.id === id)) return;
    }
  }
}

function nextFrame(): Promise<unknown> {
  return new Promise(requestAnimationFrame);
}

/** To hundredths, as the flow stores the points of a drag. */
export function round(value: number): number {
  return Math.round(value * 100) / 100;
}
