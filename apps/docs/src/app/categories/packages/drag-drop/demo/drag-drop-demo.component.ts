import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { DocsKit, DocsPresentations } from '@docs/shared';
import { VxDragDrop, VxDropEvent } from '@vflow/drag-drop';
import { Vui } from '@vflow/ui';
import { Connection, Vflow, addEdges, addNodes, createEdges, createNodes } from 'ngx-vflow';

@Component({
  template: `<docs-demo>
    <div docsDemoBar>
      <label>
        <input type="checkbox" [checked]="ownPreview()" (change)="ownPreview.set(!ownPreview())" />
        Preview of your own (<code>vxDragPreview</code>)
      </label>
    </div>

    <div class="flex size-full">
      <aside
        class="flex w-32 flex-none flex-col gap-vui-2 border-0 border-r border-solid border-vui-border bg-vui-surface p-vui-3">
        @for (kind of palette; track kind) {
          <div
            #item="vxDraggable"
            vuiNode
            class="grid h-12.5 w-25 place-items-center text-[13px]"
            [vxDraggable]="{ data: { text: kind } }"
            [vxDragPreview]="ownPreview() ? preview : null"
            (click)="item.place()">
            {{ kind }}
          </div>
        }
      </aside>

      <!-- As large as a node of this flow, like the items of the palette: the node takes the place of the preview. -->
      <ng-template #preview let-draft>
        <div
          class="grid h-12.5 w-25 place-items-center rounded-vui-surface border-2 border-dashed border-vui-accent text-[13px] text-vui-accent">
          {{ draft.data.text }}
        </div>
      </ng-template>

      <vflow
        #flow
        vxDropzone
        class="min-w-0 flex-1"
        [nodes]="nodes()"
        [edges]="edges()"
        (initialized)="flow.fitView({ maxZoom: 0.8 })"
        (vxDrop)="add($event)"
        (connect)="connect($event)">
        <docs-node *vNode="let ctx" [ctx]="ctx" />
        <svg:g *vEdge="let ctx" docsEdge [ctx]="ctx" />
      </vflow>
    </div>
  </docs-demo>`,
  host: { class: 'block size-full' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DocsKit, DocsPresentations, Vflow, Vui, VxDragDrop],
})
export class DragDropDemoComponent {
  protected readonly palette = ['Service', 'Database', 'Queue'];
  protected readonly ownPreview = signal(false);

  protected readonly nodes = signal(
    createNodes([
      { id: 'api', point: { x: 0, y: 0 }, data: { text: 'API' } },
      { id: 'cache', point: { x: 240, y: 100 }, data: { text: 'Cache' } },
    ]),
  );

  protected readonly edges = signal(createEdges([{ id: 'api-cache', source: 'api', target: 'cache' }]));

  protected add({ node }: VxDropEvent): void {
    this.nodes.update((nodes) => addNodes([node], { nodes }));
  }

  protected connect(connection: Connection): void {
    this.edges.update((edges) =>
      addEdges(createEdges([{ id: crypto.randomUUID(), ...connection }]), { nodes: this.nodes(), edges }),
    );
  }
}
