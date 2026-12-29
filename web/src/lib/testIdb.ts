// An in-memory stand-in for the parts of idb that EmberlistDB uses.
export function createFakeIdb() {
  const stores = new Map<string, Map<string, unknown>>();
  const writes: string[] = [];

  function store(name: string) {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name)!;
  }

  const database = {
    transaction(names: readonly string[], mode: string) {
      const writable = () => {
        if (mode !== 'readwrite') throw new Error('Write in a read-only transaction');
      };
      return {
        done: Promise.resolve(),
        abort() {},
        objectStore(name: string) {
          if (!names.includes(name)) throw new Error(`${name} is outside the transaction`);
          const rows = store(name);
          return {
            get: async (key: string) => structuredClone(rows.get(key)),
            getAll: async () => structuredClone([...rows.keys()].sort().map(key => rows.get(key))),
            getAllKeys: async () => [...rows.keys()].sort(),
            put: async (value: unknown, key = (value as { id: string }).id) => {
              writable();
              writes.push(`${name}:${key}`);
              rows.set(key, structuredClone(value));
              return key;
            },
            delete: async (key: string) => {
              writable();
              if (rows.delete(key)) writes.push(`${name}:delete:${key}`);
            },
            clear: async () => {
              writable();
              writes.push(`${name}:clear`);
              rows.clear();
            },
          };
        },
      };
    },
  };

  return { database, writes, store, wipe: () => { stores.clear(); writes.length = 0; } };
}
