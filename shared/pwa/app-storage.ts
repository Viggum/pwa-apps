/**
 * App-scoped key–value storage (TS-04): every key gets the app's prefix "<appId>:",
 * so apps on the same origin never read or overwrite each other's data.
 */

/** The subset of Storage used, so tests can pass a fake. */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

declare const appStoreBrand: unique symbol;
/** A store whose keys carry the app's prefix; only appStorage() makes one, so a raw localStorage cannot be passed by mistake. */
export type AppStore = KeyValueStore & { readonly [appStoreBrand]: true };

/** A view of a store in which every key gets the app's prefix "<appId>:". */
export function appStorage(store: KeyValueStore, appId: string): AppStore {
  const key = (name: string): string => `${appId}:${name}`;
  return {
    getItem: (name: string) => store.getItem(key(name)),
    setItem: (name: string, value: string) => store.setItem(key(name), value),
    removeItem: (name: string) => store.removeItem(key(name)),
  } as AppStore;
}
