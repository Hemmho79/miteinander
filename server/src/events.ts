// Live signals per couple (server-sent events). Events carry no content, only
// what happened, so the client re-fetches through the normal, checked routes (A-02).

export type CoupleEvent = "paired" | "answered" | "revealed" | "reaction" | "config" | "unpaired" | "plus" | "vacation" | "share" | "preferences" | "ideas" | "quiz" | "own" | "checkin" | "house" | "days" | "wishes" | "coupletime";

type Listener = (event: CoupleEvent) => void;

export class EventHub {
  private listeners = new Map<string, Set<Listener>>();

  subscribe(groupId: string, listener: Listener): () => void {
    let set = this.listeners.get(groupId);
    if (!set) {
      set = new Set();
      this.listeners.set(groupId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(groupId);
    };
  }

  publish(groupId: string, event: CoupleEvent): void {
    for (const l of this.listeners.get(groupId) ?? []) l(event);
  }

  count(groupId: string): number {
    return this.listeners.get(groupId)?.size ?? 0;
  }
}
