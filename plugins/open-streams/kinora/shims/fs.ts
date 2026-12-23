// Browser stand-in for the few node:fs calls in customSources.ts. The plugin
// runtime installs a small string store on globalThis before creating the API.
type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

function store(): Store {
  const s = (globalThis as unknown as { __kinoraPluginStorage?: Store }).__kinoraPluginStorage;
  if (!s) throw new Error("plugin storage is not available");
  return s;
}

export function existsSync(path: string): boolean {
  return store().getItem(String(path)) !== null;
}

export function readFileSync(path: string): string {
  const value = store().getItem(String(path));
  if (value === null) throw new Error(`ENOENT: ${path}`);
  return value;
}

export function writeFileSync(path: string, data: unknown): void {
  store().setItem(String(path), String(data));
}

export function renameSync(from: string, to: string): void {
  const value = readFileSync(from);
  writeFileSync(to, value);
  store().removeItem(String(from));
}

export function mkdirSync(_path: string, _options?: unknown): void {}
