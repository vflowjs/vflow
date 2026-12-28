---
keyword: 'PackagesDragDrop'
---

`@vflow/drag-drop` drags new nodes from a palette onto the flow. What follows the pointer is an element of your application, not the picture of the browser's own drag and drop. Over the canvas it takes the zoom of the flow, and the dropped node appears exactly where it was. It works with a mouse, a pen and touch.

Drag an item onto the canvas, zoom with the wheel on the way, or click an item to place it in the middle.

{{ NgDocActions.demoPane("DragDropDemoComponent") }}

## Installation

```bash
npm i @vflow/drag-drop
```

The package depends on `ngx-vflow` and ships no styles.

## Usage

Put `vxDraggable` on an item of the palette with the node it creates, and `vxDropzone` on the flow:

```html
<div [vxDraggable]="{ component: DatabaseNode, data: { text: 'Database' } }">Database</div>

<vflow vxDropzone [nodes]="nodes()" (vxDrop)="add($event)" />
```

```ts
import { VxDragDrop, VxDropEvent } from '@vflow/drag-drop';

// @Component({ imports: [Vflow, VxDragDrop] })

add({ node }: VxDropEvent) {
  this.nodes.update((nodes) => addNodes([node], { nodes }));
}
```

The palette may be anywhere on the page, also in a [panel](/docs/viewport/panel) over the flow. The event brings a node that is ready for the array: it has an id and the point it was dropped at. The array stays with the application, so not adding the node is how you refuse it.

## The node to create

`vxDraggable` takes a node without `id`, `point` and `parentId`: its `component` or nothing for the `vNode` template of the flow, its `data`, `width`, `height` and the rest. `null` turns dragging off.

Nodes made from one object share its `data` value. When each node needs data of its own, such as signals inside the data, pass a function. It runs once for each drag, and it may also choose the id:

```ts
readonly database = () => ({ id: this.nextId(), component: DatabaseNode, data: { rows: signal([]) } });
```

## The preview

By default the preview is a copy of the item. Give the item the size of the node, as in the demo above, and the node takes its place without a jump.

When the item looks different from the node, pass a template to `vxDragPreview`. Its context is the node from `vxDraggable`:

```html
<div [vxDraggable]="database" [vxDragPreview]="preview">Database</div>

<ng-template #preview let-draft>
  <app-card [title]="draft.data.text" />
</ng-template>
```

The top left corner of the preview becomes the corner of the node, so give the template the size of the node too. The easiest way is a card component that the node also uses. Leave the ports to the node: `vHandle`, `vDragHandle` and `vResizable` work only inside a flow.

The preview is an element with the `data-vx-drag-preview` attribute next to the item. Style it from global styles, for example with an `opacity` or a `drop-shadow()` filter.

## Dropping into a group

With `vxDropParent` a node dropped on another one becomes its child. The point is then relative to the parent, and the node stays at the same place on screen:

```html
<vflow vxDropzone [vxDropParent]="isGroup" [nodes]="nodes()" (vxDrop)="add($event)" />
```

```ts
readonly isGroup = (node: Node<Shape>) => node.data?.().type === 'group';
```

The [Drag and drop nodes](/examples/recipes/drag-and-drop-nodes) recipe does it with a group that nodes can also leave.

## Without dragging

An item takes the focus, and Enter places its node in the middle of the flow. For people who cannot drag, offer the same on a click with `place()`:

```html
<div #item="vxDraggable" [vxDraggable]="database" (click)="item.place()">Database</div>
```

A click that ends a drag is not reported. Escape cancels a drag.

## Reference

| `[vxDraggable]`    |                                                                          |
| ------------------ | ------------------------------------------------------------------------ |
| `vxDraggable`      | The node to create, a function that returns it, or `null` to turn it off |
| `vxDragPreview`    | `TemplateRef` that draws the preview instead of a copy of the item       |
| `place()`          | Places the node in the middle of the flow                                |
| `data-vx-dragging` | Attribute of the item while it is dragged                                |

| `vflow[vxDropzone]` |                                                                       |
| ------------------- | --------------------------------------------------------------------- |
| `vxDropParent`      | `(node: Node) => boolean`: which nodes take a dropped node as a child |
| `(vxDrop)`          | `{ node }`, ready for the `nodes` array                               |

## Good to know

- The preview snaps to the `snapGrid` of the flow over the canvas. Auto-pan and the alignment helper work for nodes that are already in the flow, not for a new one on its way.
- An item sets `touch-action: none`, so a touch on it drags at once. In a palette that scrolls, put `style="touch-action: pan-y"` on the items: a vertical swipe scrolls and a horizontal one drags.
- With several drop zones on a page, the flow under the pointer gets the node. Enter and `place()` use the first one.
