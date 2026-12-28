import { VxDraggable } from './lib/draggable.directive';
import { VxDropzone } from './lib/dropzone.directive';

export { VxDraggable, type VxNodeDraft, type VxNodeFactory } from './lib/draggable.directive';
export { VxDropzone, type VxDropEvent } from './lib/dropzone.directive';

/** Convenience imports; every directive is also independently importable. */
export const VxDragDrop = [VxDraggable, VxDropzone] as const;
