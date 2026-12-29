import { VxDraggable } from './lib/draggable.directive';
import { VxDropzone } from './lib/dropzone.directive';

export { VxDraggable, type NodeFactory } from './lib/draggable.directive';
export { VxDropzone, type NodeDraft, type NodeDropEvent } from './lib/dropzone.directive';

/** Convenience imports; every directive is also independently importable. */
export const VxDragDrop = [VxDraggable, VxDropzone] as const;
