import { Injectable } from '@angular/core';
import type { VxDropzone } from './dropzone.directive';

/** Connects the palette with the flows: they have no common ancestor to provide a service at. */
@Injectable({ providedIn: 'root' })
export class DropzoneRegistry {
  private readonly zones = new Set<VxDropzone<any>>();

  /** Adds the zone and returns the function that removes it. */
  public add(zone: VxDropzone<any>): () => void {
    this.zones.add(zone);

    return () => this.zones.delete(zone);
  }

  /** The flow that gets a node placed without a pointer; not one in a hidden tab. */
  public firstVisible(): VxDropzone | undefined {
    return [...this.zones].find(({ element }) => element.offsetWidth > 0);
  }

  /** The zone whose canvas is on top at the client position. A panel over the canvas, such as a palette, is not it. */
  public at({ x, y }: { x: number; y: number }): VxDropzone | null {
    for (const zone of this.zones) {
      const hit = (zone.element.getRootNode() as Document | ShadowRoot).elementFromPoint(x, y);
      if (hit?.closest('vflow') === zone.element && !hit.closest('[data-v-panel]')) return zone;
    }
    return null;
  }
}
