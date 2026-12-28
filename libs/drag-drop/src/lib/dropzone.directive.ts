import { DestroyRef, Directive, ElementRef, inject, input, output } from '@angular/core';
import { Node, NodeWithDefaults, VflowComponent } from 'ngx-vflow';
import { DropzoneRegistry } from './dropzone-registry.service';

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
}
