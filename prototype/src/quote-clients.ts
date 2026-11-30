export type QuoteClient = { id: string; name: string; email?: string; phone?: string };

export const clientKey = "myllo-prototype-clients-v1";

function isClient(value: unknown): value is QuoteClient {
  if (!value || typeof value !== "object") return false;
  const client = value as Partial<QuoteClient>;
  return typeof client.id === "string" && typeof client.name === "string" && Boolean(client.name.trim());
}

export function loadClients(): QuoteClient[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(clientKey) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isClient) : [];
  } catch {
    return [];
  }
}

export function sameClientName(left: string, right: string) {
  const normalize = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("it-IT");
  return normalize(left) === normalize(right);
}

export async function saveClient(name: string) {
  function save() {
    const clients = loadClients();
    const existing = clients.find((client) => sameClientName(client.name, name));
    if (existing) return existing;

    const client = { id: crypto.randomUUID(), name: name.trim() };
    clients.push(client);
    localStorage.setItem(clientKey, JSON.stringify(clients));
    return client;
  }

  return navigator.locks ? navigator.locks.request(clientKey, save) : save();
}
