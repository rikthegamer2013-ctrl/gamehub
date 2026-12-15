// WebSocket client for multiplayer rooms.
export class RaceNet {
  constructor(path = '/ws/race') {
    this.path = path;
    this.ws = null;
    this.handlers = new Set();
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${this.path}`);
      this.ws = ws;
      let opened = false;
      ws.onopen = () => {
        opened = true;
        resolve();
      };
      ws.onerror = () => {
        if (!opened) reject(new Error('Could not connect. Are you logged in?'));
      };
      ws.onmessage = (e) => {
        let d;
        try {
          d = JSON.parse(e.data);
        } catch {
          return;
        }
        for (const h of this.handlers) h(d);
      };
      ws.onclose = () => {
        if (!opened) reject(new Error('Could not connect. Are you logged in?'));
        for (const h of this.handlers) h({ t: 'closed' });
      };
    });
  }

  get open() {
    return this.ws && this.ws.readyState === 1;
  }

  send(obj) {
    if (this.open) this.ws.send(JSON.stringify(obj));
  }

  on(fn) {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  }

  close() {
    try {
      this.ws?.close();
    } catch {}
    this.handlers.clear();
  }
}
