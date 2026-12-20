<style>
  .post-author { display: flex; align-items: center; gap: 12px; margin: 16px 0 24px; }
  .post-author img { width: 40px; height: 40px; border-radius: 50%; }
  .post-author-name { display: block; font-weight: 600; color: var(--ng-doc-heading-color); }
  .post-author time { display: block; font-size: 0.875em; color: var(--ng-doc-text-muted); }
</style>

<div class="post-author">
  <img src="https://github.com/artem-mangilev.png?size=80" alt="" width="40" height="40" />
  <div>
    <span class="post-author-name">Artem Mangilev</span>
    <time datetime="2026-12-20">December 20, 2026</time>
  </div>
</div>

If you need a node editor in Angular, you will most likely end up choosing between two libraries: [Foblex
Flow](https://flow.foblex.com/) and vflow (`ngx-vflow` on npm). I wrote the second one, so I'm not a neutral judge. To
keep this useful anyway, I checked everything about Foblex Flow against its docs, changelog and published package, and
I say plainly where it does more.

I compare **vflow 3.0** with **Foblex Flow 19.5**, the current versions in December 2026.

## The short answer

Pick **vflow** if you want to hand the library an array of nodes and an array of edges and let it do the rest. It's
also the one with edges that route around nodes, and with a UI kit you own.

Pick **Foblex Flow** if you want undo and redo out of the box, connections drawn from the keyboard, bend points on
connections, rotated nodes, or support for Angular older than 20.

## What they share

Quite a lot. Both are MIT-licensed, made for Angular from the start and work without `zone.js`. Nodes are
your own HTML and Angular components. Both have drag, pan and zoom, a minimap, a selection box, resizing,
nested nodes, alignment guides, reconnecting, auto-pan, dagre and ELK layouts, and a guide for AI agents inside the npm package.

So a feature list alone won't decide it. The way you write the code might.

## The main difference: who renders the graph

In vflow the graph is data. You pass `nodes` and `edges`, and describe once what a node and an edge look like:

{% raw %}

```ts
import { Component, signal } from '@angular/core';
import { addEdges, Connection, createNodes, Edge, Vflow } from 'ngx-vflow';

@Component({
  selector: 'app-vflow-editor',
  imports: [Vflow],
  template: `
    <vflow [nodes]="nodes" [edges]="edges()" (connect)="connect($event)">
      <div *vNode="let ctx of nodes" class="step">
        <span vHandle handleType="target" position="left" class="port"></span>
        {{ ctx.data().label }}
        <span vHandle handleType="source" position="right" class="port"></span>
      </div>

      <svg:g *vEdge="let ctx">
        <svg:path class="link" [attr.d]="ctx.path()" />
      </svg:g>
    </vflow>
  `,
})
export class VflowEditor {
  nodes = createNodes([
    { id: 'fetch', point: { x: 40, y: 80 }, data: { label: 'Fetch orders' } },
    { id: 'remind', point: { x: 280, y: 80 }, data: { label: 'Send reminder' } },
  ]);

  edges = signal<Edge[]>([]);

  connect(connection: Connection) {
    this.edges.update((edges) => addEdges([{ id: crypto.randomUUID(), ...connection }], { nodes: this.nodes, edges }));
  }
}
```

{% endraw %}

In Foblex Flow the graph is a template. You loop over your own records and put directives on the elements:

{% raw %}

```ts
import { Component, signal } from '@angular/core';
import { FCreateConnectionEvent, FFlowModule } from '@foblex/flow';

@Component({
  selector: 'app-foblex-editor',
  imports: [FFlowModule],
  template: `
    <f-flow fDraggable (fCreateConnection)="connect($event)">
      <f-canvas fZoom>
        <f-connection-for-create />

        @for (edge of edges(); track edge.id) {
          <f-connection [fConnectionId]="edge.id" [fSourceId]="edge.source" [fTargetId]="edge.target" />
        }

        @for (node of nodes; track node.id) {
          <div fNode fDragHandle class="step" [fNodeId]="node.id" [(fNodeTransform)]="node.transform">
            <span fConnector fConnectorType="target" [fConnectorId]="node.id + '-in'" class="port"></span>
            {{ node.label }}
            <span fConnector fConnectorType="source" [fConnectorId]="node.id + '-out'" class="port"></span>
          </div>
        }
      </f-canvas>
    </f-flow>
  `,
})
export class FoblexEditor {
  nodes = [
    { id: 'fetch', transform: { x: 40, y: 80 }, label: 'Fetch orders' },
    { id: 'remind', transform: { x: 280, y: 80 }, label: 'Send reminder' },
  ];

  edges = signal<{ id: string; source: string; target: string }[]>([]);

  connect({ sourceId, targetId }: FCreateConnectionEvent) {
    if (!targetId) return;
    this.edges.update((edges) => [...edges, { id: crypto.randomUUID(), source: sourceId, target: targetId }]);
  }
}
```

{% endraw %}

Both are good Angular code. A few things follow from the difference, though:

- **What an edge points to.** A vflow edge connects nodes by id, plus a handle id when a node has several handles.
  A Foblex connection connects connectors, so every connector needs its own id.
- **When your data changes.** vflow writes to the `point` signal of a node on every step of a drag, so anything you
  compute from it stays live. Foblex Flow moves the element itself and reports the new position when the drag ends.
- **What is on by default.** In vflow drag, pan, zoom and the connection line work at once, and you turn off what
  you don't need. In Foblex Flow you add them one by one: `fDraggable`, `fZoom`, `f-connection-for-create`.

## Feature by feature

|                                   | vflow 3.0                                                                             | Foblex Flow 19.5                                              |
| --------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Angular                           | 20 and later; older versions go back to Angular 16                                    | 17.3 and later; older lines go back to Angular 12             |
| Undo and redo                     | A [recipe](/examples/recipes/undo-redo) you copy                                      | Built in, opt-in with `withFlowState()`                       |
| Connection rules                  | A [validator function](/docs/handles/connections) that sees both nodes and their data | Allow-lists of connector ids and categories                   |
| Starting a connection             | Drag                                                                                  | Drag, click or keyboard                                       |
| Edge paths                        | Straight, bezier, step, smooth step or your own function                              | Straight, bezier, segment, adaptive curve or your own builder |
| Edges around other nodes          | [`@vflow/routing`](/packages/routing)                                                 | Not built in; users can add bend points by hand               |
| Bend points on edges              | No                                                                                    | Yes, `f-connection-waypoints`                                 |
| Rotating nodes                    | No                                                                                    | Yes, `fRotateHandle`                                          |
| Groups that fit their children    | [`@vflow/auto-size`](/packages/auto-size)                                             | Built in                                                      |
| Dragging new nodes from a palette | A [recipe](/examples/recipes/drag-and-drop-nodes)                                     | Built in, `fExternalItem`                                     |
| Layouts                           | [`@vflow/layout`](/packages/layout): dagre, ELK, d3-hierarchy, d3-force, animation    | Packages for dagre and ELK                                    |
| Ready-made look                   | [A UI kit](/packages/ui/overview) copied into your project, Tailwind CSS 4            | A default SCSS theme with CSS variables                       |

## Keyboard and screen readers

Both libraries describe the graph to screen readers, announce what happens and let you translate the texts. The
keyboard works differently.

In vflow it's on by default, and every node and edge is a Tab stop, like buttons on a page. You can select, move,
delete, pan and zoom, but you [can't create a connection](/docs/interactions/accessibility) without a pointer.

In Foblex Flow you turn it on with `withA11y()`. The whole flow is then one Tab stop, and the arrow keys walk from node
to node in space. You can also start a connection, choose its target and confirm it, all from the keyboard. If
that's a hard requirement for you, Foblex Flow is ahead here.

## Large graphs

I don't give you numbers here, because I haven't run the same benchmark on both libraries, and a benchmark by the
author of one of them wouldn't convince you anyway. But the approaches are different, and that you can compare.

vflow has [virtualization](/docs/performance/virtualization) behind one input. A node is created the first time you
get to it and is only hidden when it leaves the view. Minimap, edges and `fitView()` know about the nodes that aren't
created yet. The price is memory: a node you've seen once stays there.

Foblex Flow creates nodes in portions with `fVirtualFor`, and can move the path calculation of connections to a web
worker. In 19.5 `fVirtualFor` also learned to mount only the nodes in view. It's new: the
[changelog](https://github.com/Foblex/f-flow/blob/main/CHANGELOG.md) calls it an early opt-in and lists its limits, for
example that a connection to a node you haven't reached yet isn't drawn.

Whatever you choose, build a screen with your real nodes and your real amount of them, and measure that.

## So which one?

Choose **vflow** if:

- your graph already lives in arrays of nodes and edges, or you're coming from React Flow;
- edges must go around nodes on their own;
- you use Tailwind and want to own the code of your nodes;
- the graph is large, and most of it is off-screen.

Choose **Foblex Flow** if:

- you're on Angular 17.3 to 19 and can't upgrade;
- you want undo and redo without writing them;
- your users draw schematics: rotate parts and bend wires by hand;
- connections must be made from the keyboard.

Foblex has [its own comparison](https://flow.foblex.com/docs/ngx-vflow-vs-foblex-flow), so read the other side too. It
was last updated in August 2026 and describes vflow 2.x, so it doesn't know about the new accessibility, layout and
routing yet.

And the best test is still an evening with both. Take your most complicated node, build it twice, and you'll know. For
vflow, start with the [Quickstart](/docs/getting-started/quickstart). If I got something wrong about either
library, tell me on [GitHub](https://github.com/vflowjs/vflow/issues), and I'll fix it.
