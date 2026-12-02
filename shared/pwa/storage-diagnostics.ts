/**
 * Lists the caches and localStorage keys this page can see, marking which
 * belong to the given app (TS-04: cache names start with "<appId>-", storage
 * keys with "<appId>:"). Used to verify app isolation on the iPhone: a
 * home-screen app should see only its own data. Text only, never HTML (TS-02).
 */
export async function renderStorageDiagnostics(appId: string, list: HTMLElement): Promise<void> {
  const cacheNames = 'caches' in window ? await caches.keys() : [];
  const storageKeys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key !== null) storageKeys.push(key);
  }

  const rows = [
    ...cacheNames.sort().map((name) => ({ own: name.startsWith(`${appId}-`), text: `välimuisti: ${name}` })),
    ...storageKeys.sort().map((key) => ({ own: key.startsWith(`${appId}:`), text: `localStorage: ${key}` })),
  ];

  list.replaceChildren();
  if (rows.length === 0) rows.push({ own: true, text: 'Ei tallennettuja tietoja.' });
  for (const row of rows) {
    const item = document.createElement('li');
    item.textContent = row.own ? row.text : `MUU SOVELLUS · ${row.text}`;
    list.append(item);
  }
}
