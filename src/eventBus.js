// 海港突击 · HARBOR ASSAULT — 轻量级生命周期事件总线（解耦主循环、战术动作、弹道特效、UI 与音效）

export class HarborEventBus {
  constructor(maxHistory = 40) {
    this._listeners = new Map();
    this._maxHistory = maxHistory;
    this.history = [];
  }

  on(event, handler) {
    if (typeof handler !== 'function') return () => {};
    let set = this._listeners.get(event);
    if (!set) {
      set = new Set();
      this._listeners.set(event, set);
    }
    set.add(handler);
    return () => this.off(event, handler);
  }

  once(event, handler) {
    if (typeof handler !== 'function') return () => {};
    const wrap = payload => {
      this.off(event, wrap);
      handler(payload);
    };
    return this.on(event, wrap);
  }

  off(event, handler) {
    const set = this._listeners.get(event);
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) this._listeners.delete(event);
  }

  emit(event, payload = {}) {
    this.history.push({ event, ts: Date.now(), payload });
    if (this.history.length > this._maxHistory) this.history.shift();
    const set = this._listeners.get(event);
    if (!set || set.size === 0) return 0;
    let invoked = 0;
    for (const fn of [...set]) {
      try {
        fn(payload);
        invoked++;
      } catch (err) {
        console.warn(`[EventBus:${event}]`, err);
      }
    }
    return invoked;
  }

  clear(event = null) {
    if (event) this._listeners.delete(event);
    else this._listeners.clear();
  }
}
