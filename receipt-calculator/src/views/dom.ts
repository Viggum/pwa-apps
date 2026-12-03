/** The small DOM helpers of the views. Text is always set as text, never as HTML (TS-02). */

export function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text; // recognised text is untrusted (TS-02): text only, never HTML
  if (className) node.className = className;
  return node;
}
