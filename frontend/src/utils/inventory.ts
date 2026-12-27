import type { InventoryItem } from '../types/vtt';

export function addInventoryItem(items: InventoryItem[], item: Omit<InventoryItem, 'id' | 'quantity'>, quantity = 1) {
  const stackable = item.kind === 'misc' || item.kind === 'potion_hp' || item.kind === 'potion_mp';
  const match = stackable
    ? items.findIndex((entry) => entry.name === item.name && entry.kind === item.kind)
    : -1;
  if (match >= 0) {
    return items.map((entry, index) => index === match
      ? { ...entry, quantity: (entry.quantity || 1) + quantity }
      : entry);
  }
  return [...items, { ...item, id: `adv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, quantity }];
}

export function countItem(items: InventoryItem[], name: string): number {
  return items.filter((item) => item.name === name).reduce((sum, item) => sum + Math.max(0, item.quantity || 0), 0);
}

export function takeItems(items: InventoryItem[], required: Array<{ name: string; quantity: number }>) {
  const next = [...items];
  for (const requirement of required) {
    let remaining = requirement.quantity;
    for (let index = next.length - 1; index >= 0 && remaining > 0; index -= 1) {
      const item = next[index];
      if (item.name !== requirement.name) continue;
      const take = Math.min(remaining, item.quantity || 1);
      remaining -= take;
      const quantity = (item.quantity || 1) - take;
      if (quantity <= 0) next.splice(index, 1);
      else next[index] = { ...item, quantity };
    }
  }
  return next;
}
