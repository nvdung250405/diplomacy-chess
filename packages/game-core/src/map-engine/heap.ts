/**
 * Minimal binary min-heap keyed by numeric `cost` property.
 */
export class BinaryMinHeap<T extends { cost: number }> {
  private readonly data: T[] = [];

  get size(): number {
    return this.data.length;
  }

  push(item: T): void {
    const d = this.data;
    d.push(item);
    let i = d.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      const parent = d[p];
      const current = d[i];
      if (!parent || !current || parent.cost <= current.cost) break;
      d[p] = current;
      d[i] = parent;
      i = p;
    }
  }

  pop(): T | null {
    const d = this.data;
    if (d.length === 0) return null;
    const top = d[0] ?? null;
    const last = d.pop();
    if (d.length > 0 && last !== undefined) {
      d[0] = last;
      let i = 0;
      const n = d.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let s = i;
        const itemL = d[l];
        const itemR = d[r];
        let itemS = d[s];
        if (l < n && itemL && itemS && itemL.cost < itemS.cost) {
          s = l;
          itemS = itemL;
        }
        if (r < n && itemR && itemS && itemR.cost < itemS.cost) {
          s = r;
          itemS = itemR;
        }
        if (s === i) break;
        const itemI = d[i];
        if (!itemI || !itemS) break;
        d[i] = itemS;
        d[s] = itemI;
        i = s;
      }
    }
    return top;
  }
}
