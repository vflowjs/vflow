# @vflow/drag-drop

Drag nodes from a palette onto an [ngx-vflow](https://www.ngx-vflow.org/) flow. What follows the pointer is a copy of the palette item, or a component of yours, not the picture of the browser's own drag and drop. Over the canvas it takes the zoom of the flow, and the dropped node takes its exact place.

```bash
npm i @vflow/drag-drop
```

```html
<div [vxDraggable]="{ data: { text: 'Database' } }">Database</div>

<vflow vxDropzone [nodes]="nodes()" (vxDrop)="add($event)" />
```

```ts
import { NodeDropEvent, VxDragDrop } from '@vflow/drag-drop';

@Component({ imports: [Vflow, VxDragDrop], … })

add({ node }: NodeDropEvent) {
  this.nodes.update((nodes) => addNodes([node], { nodes }));
}
```

See the [Drag and drop](https://www.ngx-vflow.org/packages/drag-drop) page for your own preview, groups and the keyboard. Requires `ngx-vflow` 3 and Angular 20 or later. Versions and releases are shared with `ngx-vflow`.
