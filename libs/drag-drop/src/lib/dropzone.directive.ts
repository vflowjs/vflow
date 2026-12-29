import { DestroyRef, Directive, ElementRef, ErrorHandler, inject, input, output } from '@angular/core';
import { Node, NodeWithDefaults, Point, StaticNode, VflowComponent, createNode } from 'ngx-vflow';
import { DropzoneRegistry } from './dropzone-registry.service';

/** A node without what the drop decides: its point and its parent. Without an `id` it gets a random one. */
export type NodeDraft<T = any> = Omit<StaticNode<T>, 'id' | 'point' | 'parentId'> & { id?: string };

/** The data type of a node type. */
type DataOf<N> = N extends Node<infer T> ? T : never;

/** Frames to wait for a dropped node to be shown. */
const MAX_FRAMES = 60;

/** Payload of `(vxDrop)`. `N` is the node type of the flow. */
export interface NodeDropEvent<N extends Node = Node<any>> {
  /**
   * The new node, ready for the `nodes` array: with an id, the point it was dropped at and, over a node accepted by
   * `vxDropParent`, its parent. Its data is typed as the data of the flow; that the palette offers such data is up to
   * the application, as nothing connects the types of the two.
   */
  node: NodeWithDefaults<DataOf<N>>;
  /**
   * Keeps the preview in place until the promise settles, for a node that a server creates. The application adds the
   * node before that, with this id or another one; without a node, or with an error, the preview goes away. Call it in
   * the handler itself, before any `await`. A node placed without a drag has no preview to keep.
   */
  waitFor: (work: Promise<unknown>) => void;
}

/**
 * Accepts the nodes dragged from `[vxDraggable]` elements. The flow does not add the node: the application does, in
 * `(vxDrop)`. The preview stays in place until the node is shown; if the application adds no node, it goes away.
 * `N` is the node type of the `nodes` input of the flow, which a template infers.
 *
 * ```html
 * <vflow vxDropzone [nodes]="nodes()" (vxDrop)="add($event)" />
 * ```
 */
@Directive({ selector: 'vflow[vxDropzone]' })
export class VxDropzone<N extends Node = Node<any>> {
  /** Type witness: the `nodes` of the flow, from the same binding. The directive never reads it. */
  public readonly nodes = input<readonly N[]>();

  /** Which nodes take a node dropped on them as a child, such as groups; none by default. */
  public readonly vxDropParent = input<(node: N) => boolean>(() => false);

  /** A node was dropped on the canvas, or placed there with a click, the keyboard or `place()`. */
  public readonly vxDrop = output<NodeDropEvent<N>>();

  /** @internal */
  public readonly flow = inject<VflowComponent<N>>(VflowComponent);
  /** @internal */
  public readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private readonly errors = inject(ErrorHandler);
  private readonly destroyed: Promise<void>;

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(inject(DropzoneRegistry).add(this));
    this.destroyed = new Promise((resolve) => destroyRef.onDestroy(resolve));
  }

  /**
   * Reports the node with its corner at a flow-space point. Its parent is the topmost node under the client position
   * `pointer` that takes children; without one, nobody pointed at a parent. Settles when the node is shown, or when
   * the application did not add it.
   * @internal
   */
  public async receive(draft: NodeDraft & { id: string }, corner: Point, pointer?: Point): Promise<void> {
    const inFlow = pointer && this.flow.clientToFlowPosition(pointer);
    const parent = inFlow && this.flow.getNodesAtPoint(inFlow).find(({ node }) => this.vxDropParent()(node));
    // Both ends of the vector from the pointer to the corner are the same in the space of the parent.
    const point = parent
      ? {
          x: round(parent.nodeSpacePoint.x + corner.x - inFlow.x),
          y: round(parent.nodeSpacePoint.y + corner.y - inFlow.y),
        }
      : corner;
    const before = new Set(this.flow.nodes().map(({ id }) => id));
    const pending: Promise<unknown>[] = [];
    this.vxDrop.emit({
      waitFor: (work) => pending.push(work.catch((error: unknown) => this.errors.handleError(error))),
      node: createNode<DataOf<N>>({
        ...draft,
        point,
        parentId: parent?.node.id ?? null,
      }),
    });

    await Promise.race([Promise.all(pending), this.destroyed]);
    await this.shown(before);
  }

  /** @internal A node already has its corner at this point. */
  public isTaken({ x, y }: Point): boolean {
    return this.flow.nodes().some((node) => Math.hypot(node.point().x - x, node.point().y - y) < 1);
  }

  /** Settles when a node that was not there before is shown, or when there is none; a server may change its id. */
  private async shown(before: ReadonlySet<string>): Promise<void> {
    const added = () => this.flow.nodes().filter(({ id }) => !before.has(id));
    // The flow marks a node without its measured place with `data-v-pending`, and a lazy component is empty at first.
    const isShown = ({ id }: Node) =>
      !!this.element.querySelector<HTMLElement>(`[data-v-root] [data-v-node="${CSS.escape(id)}"]:not([data-v-pending])`)
        ?.offsetWidth;
    // The array reaches the flow with the change detection that follows the event.
    await nextFrame();
    for (let frame = 0; frame < MAX_FRAMES && !added().some(isShown); frame++) {
      await nextFrame();
      if (!added().length) return;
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
