import { ChangeDetectionStrategy, Component, ErrorHandler, signal, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Node, Vflow, VflowComponent, addNodes, createNodes } from 'ngx-vflow';
import { page, userEvent } from 'vitest/browser';
import { dispatchPointer } from '../../../ngx-vflow/src/lib/vflow/gestures/pointer-events.testing';
import { NodeDraft, NodeDropEvent, NodeFactory, VxDragDrop } from '../public-api';

@Component({
  template: `<div style="position: relative; width: 140px; height: 70px" class="card">
    component
    <i vHandle handleType="source" position="right" style="width: 10px; height: 10px"></i>
  </div>`,
  imports: [Vflow],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class CardComponent {}

@Component({
  template: `
    @if (paletteShown()) {
      <div
        #item="vxDraggable"
        class="item"
        style="position: absolute; left: 10px; top: 20px; width: 100px; height: 40px"
        [vxDraggable]="source()"
        [vxDragPreview]="ownPreview() ? preview : null"
        [vxPlaceOnClick]="placeOnClick()"
        (click)="clicks = clicks + 1">
        Item
        <input id="inner" class="inner" style="width: 20px" />
      </div>
      <div class="scrolling" style="touch-action: pan-y" [vxDraggable]="source()"></div>
      <button class="add" style="position: absolute; top: 80px" (click)="item.place()">Add</button>
      <button
        class="native"
        style="position: absolute; top: 110px"
        [vxDraggable]="source()"
        [vxPlaceOnClick]="placeOnClick()"
        (click)="clicks = clicks + 1">
        Native
      </button>
    }
    <ng-template #preview let-draft>
      <div class="own" style="width: 120px; height: 60px">own {{ draft.data.text }}</div>
    </ng-template>

    <div [hidden]="mainHidden()" style="position: absolute; left: 200px; top: 0; width: 500px; height: 400px">
      <vflow
        vxDropzone
        class="main"
        [vxDropParent]="isGroup"
        [nodes]="nodes()"
        [snapGrid]="snapGrid()"
        [minZoom]="0.1"
        (vxDrop)="add($event)">
        <ng-template let-ctx vNode [vNodeOf]="nodes()">
          @if (ctx.data().group) {
            <div class="group" [style.width.px]="ctx.width()" [style.height.px]="ctx.height()"></div>
          } @else {
            <div class="box" style="width: 120px; height: 60px">
              {{ ctx.data().text }}<i vHandle handleType="target" position="left"></i>
            </div>
          }
        </ng-template>
        <aside vPanel="bottom-left" class="panel" style="width: 50px; height: 50px"></aside>
      </vflow>
    </div>

    @if (secondShown()) {
      <div style="position: absolute; left: 0; top: 420px; width: 300px; height: 150px">
        <vflow vxDropzone class="second" [nodes]="secondNodes()" (vxDrop)="addToSecond($event)">
          <div *vNode class="other" style="width: 50px; height: 50px"></div>
          <div vPanel="top-left" class="own-item" [vxDraggable]="source()" vxPlaceOnClick>Own</div>
        </vflow>
      </div>
    }
  `,
  imports: [Vflow, VxDragDrop],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {
  readonly flow = viewChild.required<VflowComponent>(VflowComponent);
  readonly source = signal<NodeDraft | NodeFactory | null>({
    data: { text: 'New' },
  });
  readonly ownPreview = signal(false);
  readonly placeOnClick = signal(true);
  readonly paletteShown = signal(true);
  readonly secondShown = signal(false);
  readonly mainHidden = signal(false);
  readonly snapGrid = signal<[number, number]>([1, 1]);
  readonly nodes = signal<Node<any>[]>(
    createNodes<any>([
      {
        id: 'group',
        point: { x: 250, y: 200 },
        width: 200,
        height: 150,
        data: { group: true },
      },
      { id: 'a', point: { x: 20, y: 300 }, data: { text: 'A' } },
    ]),
  );
  readonly secondNodes = signal<Node[]>([]);
  readonly isGroup = (node: Node<any>) => !!node.data?.().group;
  readonly drops: Node<any>[] = [];
  accepts = true;
  /** Creates the node like a server: later, with an id of its own. */
  create: ((node: Node<any>) => Promise<Node<any>>) | null = null;
  clicks = 0;

  add({ node, waitFor }: NodeDropEvent) {
    this.drops.push(node);
    if (this.create)
      return waitFor(this.create(node).then((created) => this.nodes.update((nodes) => addNodes([created], { nodes }))));
    if (this.accepts) this.nodes.update((nodes) => addNodes([node], { nodes }));
  }

  secondWaits = false;

  addToSecond({ node, waitFor }: NodeDropEvent) {
    if (this.secondWaits) return waitFor(new Promise(() => {}));
    this.secondNodes.update((nodes) => addNodes([node], { nodes }));
  }
}

describe('drag and drop', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let root: HTMLElement;

  const item = () => root.querySelector<HTMLElement>('.item')!;
  const preview = () => root.querySelector<HTMLElement>('[data-vx-drag-preview]');
  /** The first element of the presentation, whose box is the box of the node. */
  const box = (element: Element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  };
  const added = () => host.drops.at(-1)!;
  const nodeElement = (id: string) => root.querySelector<HTMLElement>(`[data-v-root] [data-v-node="${id}"]`)!;

  const frame = () => new Promise(requestAnimationFrame);
  async function settle(frames = 5) {
    for (let i = 0; i < frames; i++) await frame();
    await fixture.whenStable();
  }

  /** Lets the scale animation of the preview end. */
  async function finishAnimations() {
    await settle();
    await Promise.all((preview()?.getAnimations() ?? []).map((animation) => animation.finished));
  }

  /** Presses the item at a point inside it and moves over the given client points. */
  async function dragTo(...path: { x: number; y: number }[]) {
    await settle();
    dispatchPointer(item(), 'pointerdown', { x: 35, y: 30 });
    for (const point of path) {
      dispatchPointer(window, 'pointermove', point);
      await settle();
    }
    await finishAnimations();
  }

  const release = (point: { x: number; y: number }) => dispatchPointer(window, 'pointerup', point);

  function expectSameBox(actual: ReturnType<typeof box>, expected: ReturnType<typeof box>) {
    for (const key of ['left', 'top', 'width', 'height'] as const) expect(actual[key]).toBeCloseTo(expected[key], 1);
  }

  beforeEach(async () => {
    // The whole flow is on the page: nothing is hit outside the window.
    await page.viewport(900, 700);
    TestBed.configureTestingModule({ imports: [HostComponent] });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    root = fixture.nativeElement;
    fixture.autoDetectChanges();
    await settle();
  });

  describe('preview', () => {
    /** What is drawn: the root of the copy or of the template. */
    const drawn = () => preview()!.firstElementChild!;

    it('is a copy of the element outside the canvas, held where the element was pressed', async () => {
      await dragTo({ x: 100, y: 150 });

      expect(drawn().textContent!.trim()).toBe('Item');
      expect(getComputedStyle(drawn()).visibility).toBe('visible');
      // The press was at a quarter of the width and of the height of the item.
      expectSameBox(box(drawn()), {
        left: 100 - 25,
        top: 150 - 10,
        width: 100,
        height: 40,
      });
      expect(item().hasAttribute('data-vx-dragging')).toBe(true);
      expect(root.querySelectorAll('#inner')).toHaveLength(1);
    });

    it('takes the zoom of the flow over the canvas and gives it up outside', async () => {
      await host.flow().zoomTo(0.5);
      await dragTo({ x: 400, y: 100 });
      expectSameBox(box(drawn()), {
        left: 387.5,
        top: 95,
        width: 50,
        height: 20,
      });

      dispatchPointer(window, 'pointermove', { x: 100, y: 150 });
      await finishAnimations();
      expect(box(drawn()).width).toBeCloseTo(100, 1);
    });

    it('follows a zoom of the flow under a still pointer', async () => {
      await dragTo({ x: 400, y: 100 });
      await host.flow().zoomTo(2);
      await finishAnimations();

      expectSameBox(box(drawn()), {
        left: 350,
        top: 80,
        width: 200,
        height: 80,
      });
    });

    it('is in the top layer, where nothing clips it, and is not a node of the flow', async () => {
      await dragTo({ x: 400, y: 100 });

      expect(preview()!.matches(':popover-open')).toBe(true);
      expect(host.flow().nodes()).toHaveLength(2);
    });

    it('is drawn with the template of the application when it has one, and follows its size', async () => {
      host.ownPreview.set(true);
      await dragTo({ x: 100, y: 150 });

      expect(preview()!.textContent!.trim()).toBe('own New');
      expectSameBox(box(drawn()), {
        left: 70,
        top: 135,
        width: 120,
        height: 60,
      });

      preview()!.querySelector<HTMLElement>('.own')!.style.width = '200px';
      await settle();
      expect(box(drawn()).left).toBeCloseTo(50, 1);
    });

    it('gives the node to the flow under the pointer', async () => {
      host.secondShown.set(true);
      await settle();
      await dragTo({ x: 150, y: 500 });
      release({ x: 150, y: 500 });
      await settle();

      expect(host.secondNodes()).toHaveLength(1);
      expect(host.drops).toHaveLength(0);
    });
  });

  describe('drop', () => {
    it.each([0.5, 1, 2])('creates the node exactly where the preview was at zoom %d', async (zoom) => {
      await host.flow().setViewport({ x: 13.3, y: -7.7, zoom });
      host.ownPreview.set(true);
      await dragTo({ x: 300, y: 80 }, { x: 411, y: 97 });
      const before = box(preview()!.querySelector('.own')!);

      release({ x: 411, y: 97 });
      await settle();

      expectSameBox(box(nodeElement(added().id).querySelector('.box')!), before);
      expect(preview()).toBeNull();
    });

    it('keeps the preview until the node is shown', async () => {
      host.source.set({ component: CardComponent });
      await dragTo({ x: 400, y: 100 });
      release({ x: 400, y: 100 });

      for (let i = 0; i < 6; i++) {
        const node = nodeElement(added().id);
        const drawn = [node, preview()];
        expect(drawn.some((element) => element && getComputedStyle(element).visibility === 'visible')).toBe(true);
        await frame();
      }
      expect(preview()).toBeNull();
    });

    it('keeps the preview until a lazy component is loaded', async () => {
      host.source.set({
        component: () => new Promise<typeof CardComponent>((resolve) => setTimeout(() => resolve(CardComponent), 150)),
      });
      await dragTo({ x: 400, y: 100 });
      release({ x: 400, y: 100 });

      for (let i = 0; i < 20; i++) {
        const drawn = [root.querySelector(`[data-v-node="${added().id}"] .card`), preview()];
        expect(drawn.some((element) => element && getComputedStyle(element).visibility === 'visible')).toBe(true);
        await frame();
      }
      expect(preview()).toBeNull();
    });

    it('lands on the snap grid, where the preview already is', async () => {
      host.snapGrid.set([50, 50]);
      host.ownPreview.set(true);
      await dragTo({ x: 411, y: 97 });
      const before = box(preview()!.querySelector('.own')!);
      release({ x: 411, y: 97 });
      await settle();

      expect(added().point()).toEqual({ x: 200, y: 100 });
      expectSameBox(box(nodeElement(added().id).querySelector('.box')!), before);
    });

    it('makes the node a child of the parent under the pointer, at the same place on screen', async () => {
      host.ownPreview.set(true);
      await dragTo({ x: 520, y: 260 });
      const before = box(preview()!.querySelector('.own')!);
      release({ x: 520, y: 260 });
      await settle();

      expect(added().parentId!()).toBe('group');
      expect(added().point()).toEqual({ x: 40, y: 45 });
      expectSameBox(box(nodeElement(added().id).querySelector('.box')!), before);
    });

    it('describes each node anew with a factory, which may choose the id', async () => {
      let count = 0;
      host.source.set(() => ({
        id: `made-${++count}`,
        data: { text: `Node ${count}` },
      }));

      for (const x of [300, 400]) {
        await dragTo({ x, y: 100 });
        release({ x, y: 100 });
        await settle();
      }

      expect(host.drops.map((node) => [node.id, node.data!().text])).toEqual([
        ['made-1', 'Node 1'],
        ['made-2', 'Node 2'],
      ]);
    });

    it('gives nodes of one draft different ids', async () => {
      for (const x of [300, 400]) {
        await dragTo({ x, y: 100 });
        release({ x, y: 100 });
        await settle();
      }

      expect(new Set(host.drops.map((node) => node.id)).size).toBe(2);
    });

    it('removes the preview when the application adds no node', async () => {
      host.accepts = false;
      await dragTo({ x: 400, y: 100 });
      release({ x: 400, y: 100 });
      await settle();

      expect(host.drops).toHaveLength(1);
      expect(preview()).toBeNull();
    });

    describe('while the application waits for a server', () => {
      let answer: { resolve: (id: string) => void; reject: (error: Error) => void };

      beforeEach(async () => {
        host.create = (node) =>
          new Promise<string>((resolve, reject) => (answer = { resolve, reject })).then((id) => ({ ...node, id }));
        host.ownPreview.set(true);
        await dragTo({ x: 400, y: 100 });
        release({ x: 400, y: 100 });
        await settle(10);
      });

      it('keeps the preview at the place of the node, through a zoom too, until the node is shown', async () => {
        await host.flow().setViewport({ x: 30, y: 20, zoom: 0.5 });
        await settle();
        const before = box(preview()!.querySelector('.own')!);

        answer.resolve('from-server');
        for (let i = 0; i < 6; i++) {
          const drawn = [root.querySelector('[data-v-node="from-server"] .box'), preview()];
          expect(drawn.some((element) => element && getComputedStyle(element).visibility === 'visible')).toBe(true);
          await frame();
        }

        expect(preview()).toBeNull();
        expectSameBox(box(nodeElement('from-server').querySelector('.box')!), before);
      });

      it('removes the preview and reports the error when the server refuses', async () => {
        const handleError = vi.spyOn(TestBed.inject(ErrorHandler), 'handleError').mockImplementation(() => {});
        const error = new Error('refused');
        answer.reject(error);
        await settle();

        expect(preview()).toBeNull();
        expect(handleError).toHaveBeenCalledWith(error);
      });
    });

    it('removes the preview when the flow goes away while the application waits', async () => {
      host.secondWaits = true;
      host.secondShown.set(true);
      await settle();
      await dragTo({ x: 150, y: 500 });
      release({ x: 150, y: 500 });
      await settle();
      expect(preview()).not.toBeNull();

      host.secondShown.set(false);
      await settle();
      expect(preview()).toBeNull();
    });

    it('does nothing outside the canvas or on a panel over it', async () => {
      const panel = root.querySelector('.panel')!.getBoundingClientRect();
      for (const point of [
        { x: 100, y: 150 },
        { x: panel.left + 10, y: panel.top + 10 },
      ]) {
        await dragTo(point);
        release(point);
        await settle();
        expect(preview()).toBeNull();
      }

      expect(host.drops).toHaveLength(0);
    });
  });

  describe('cancellation', () => {
    it('ends the drag on Escape, and the next drag works', async () => {
      await dragTo({ x: 400, y: 100 });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
      expect(preview()).toBeNull();
      expect(item().hasAttribute('data-vx-dragging')).toBe(false);
      release({ x: 400, y: 100 });
      expect(host.drops).toHaveLength(0);

      await dragTo({ x: 400, y: 100 });
      release({ x: 400, y: 100 });
      expect(host.drops).toHaveLength(1);
    });

    it('ends the drag when the browser takes the pointer or the palette goes away', async () => {
      await dragTo({ x: 400, y: 100 });
      dispatchPointer(window, 'pointercancel', { x: 400, y: 100 });
      expect(preview()).toBeNull();

      await dragTo({ x: 400, y: 100 });
      host.paletteShown.set(false);
      await settle();
      expect(preview()).toBeNull();
      expect(host.drops).toHaveLength(0);
    });

    it('goes on when the flow under it goes away', async () => {
      host.secondShown.set(true);
      await settle();
      await dragTo({ x: 150, y: 500 });
      host.secondShown.set(false);
      await settle();
      expect(preview()).not.toBeNull();

      release({ x: 400, y: 100 });
      await settle();
      expect(host.drops).toHaveLength(1);
      expect(preview()).toBeNull();
    });
  });

  it('takes touch for the drag, unless the application lets a palette scroll', () => {
    expect(getComputedStyle(item()).touchAction).toBe('none');
    expect(getComputedStyle(root.querySelector('.scrolling')!).touchAction).toBe('pan-y');
  });

  it('swallows the click that ends a drag, and only that one', async () => {
    await dragTo({ x: 400, y: 100 });
    release({ x: 400, y: 100 });
    item().click();
    expect(host.clicks).toBe(0);

    await settle();
    item().click();
    expect(host.clicks).toBe(1);
  });

  it('cancels when the button was released out of sight', async () => {
    await dragTo({ x: 400, y: 100 });
    window.dispatchEvent(
      new PointerEvent('pointermove', {
        pointerId: 1,
        pointerType: 'mouse',
        clientX: 410,
        buttons: 0,
      }),
    );

    expect(preview()).toBeNull();
    expect(host.drops).toHaveLength(0);
  });

  it('takes a press that hardly moved for a click, which places the node', async () => {
    dispatchPointer(item(), 'pointerdown', { x: 35, y: 30 });
    dispatchPointer(window, 'pointermove', { x: 37, y: 30 });
    release({ x: 37, y: 30 });
    item().click();
    await settle();

    expect(host.clicks).toBe(1);
    expect(preview()).toBeNull();
    expect(host.drops).toHaveLength(1);
  });

  it('does not drag with null or with another button', async () => {
    dispatchPointer(item(), 'pointerdown', { x: 35, y: 30, button: 2 });
    dispatchPointer(window, 'pointermove', { x: 100, y: 150, button: 2 });
    release({ x: 100, y: 150 });
    expect(preview()).toBeNull();

    host.source.set(null);
    await settle();
    await dragTo({ x: 100, y: 150 });
    expect(preview()).toBeNull();
    item().click();
    expect(host.drops).toHaveLength(0);
    expect(item().getAttribute('aria-disabled')).toBe('true');
    expect(item().hasAttribute('tabindex')).toBe(false);
  });

  it('swallows the click of a release after Escape', async () => {
    await dragTo({ x: 60, y: 45 });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(preview()).toBeNull();
    dispatchPointer(window, 'pointermove', { x: 90, y: 45 });
    expect(preview()).toBeNull();
    release({ x: 60, y: 45 });
    item().click();
    expect(host.clicks).toBe(0);
    await settle();
    item().click();
    expect(host.clicks).toBe(1);
  });

  it('ends the drag when the window loses the focus', async () => {
    await dragTo({ x: 100, y: 150 });
    window.dispatchEvent(new Event('blur'));
    expect(preview()).toBeNull();
  });

  it('lands where the preview was after a zoom under a still pointer, on the snap grid too', async () => {
    host.snapGrid.set([50, 50]);
    await host.flow().setViewport({ x: 13, y: 7, zoom: 0.5 });
    host.ownPreview.set(true);
    await dragTo({ x: 400, y: 100 });
    await host.flow().setViewport({ x: 33, y: 27, zoom: 0.8 });
    await finishAnimations();
    const before = box(preview()!.querySelector('.own')!);
    release({ x: 400, y: 100 });
    await settle();
    expectSameBox(box(nodeElement(added().id).querySelector('.box')!), before);
  });

  describe('without a drag', () => {
    const press = (target: Element, key: string, repeat = false) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }));
    const enter = (target: Element) => press(target, 'Enter');

    it('places the node in the middle of the flow with Enter, each beside the last one', async () => {
      enter(item());
      await settle(8);
      // The flow is 500×400 and the item, which stands for the node, 100×40.
      expect(added().point()).toEqual({ x: 200, y: 180 });
      // The middle is over the group, which nobody pointed at.
      expect(added().parentId!()).toBeNull();

      enter(item());
      await settle(8);
      expect(added().point()).toEqual({ x: 224, y: 204 });
      expect(preview()).toBeNull();
    });

    it('places one node with Space, which does not scroll the page, however long it is held', () => {
      expect(press(item(), ' ')).toBe(false);
      expect(press(item(), ' ', true)).toBe(false);

      expect(host.drops).toHaveLength(1);
    });

    it('places one node with each key of a native button', async () => {
      root.querySelector<HTMLElement>('.native')!.focus();
      await userEvent.keyboard('{Enter}');
      expect(host.drops).toHaveLength(1);
      await userEvent.keyboard(' ');
      expect(host.drops).toHaveLength(2);
    });

    it('does not place the node with a click by default', () => {
      root.querySelector<HTMLElement>('.scrolling')!.click();

      expect(host.drops).toHaveLength(0);
    });

    it('leaves the click to the application with vxPlaceOnClick off, but not the keys', async () => {
      host.placeOnClick.set(false);
      await settle();
      const native = root.querySelector<HTMLElement>('.native')!;
      item().click();
      native.click();
      expect(host.clicks).toBe(2);
      expect(host.drops).toHaveLength(0);

      enter(item());
      expect(host.drops).toHaveLength(1);
      native.focus();
      await userEvent.keyboard('{Enter}');
      await userEvent.keyboard(' ');
      expect(host.drops).toHaveLength(3);
      expect(host.clicks).toBe(2);
    });

    it('takes the id of the draft', () => {
      host.source.set({ id: 'orders', data: { text: 'Orders' } });
      fixture.detectChanges();
      item().click();

      expect(added().id).toBe('orders');
    });

    it('places the node in the flow the item is in', async () => {
      host.secondShown.set(true);
      await settle();
      root.querySelector<HTMLElement>('.own-item')!.click();

      expect(host.secondNodes()).toHaveLength(1);
      expect(host.drops).toHaveLength(0);
    });

    it('places the node in the first visible flow, and nowhere when there is none', async () => {
      host.mainHidden.set(true);
      await settle();
      item().click();
      expect(host.drops).toHaveLength(0);

      host.secondShown.set(true);
      await settle();
      item().click();
      expect(host.secondNodes()).toHaveLength(1);
      expect(host.drops).toHaveLength(0);
    });

    it('leaves the keys and clicks to a control inside the item', async () => {
      const inner = root.querySelector<HTMLElement>('.inner')!;
      enter(inner);
      press(inner, ' ');
      inner.click();
      await settle(8);

      expect(host.drops).toHaveLength(0);
    });

    it('places the node from code', async () => {
      root.querySelector<HTMLElement>('.add')!.click();
      await settle(8);

      expect(host.drops).toHaveLength(1);
    });
  });
});
