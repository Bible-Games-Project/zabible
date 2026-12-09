type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown> & { class?: string; style?: string };

/** Tiny element builder: h("button", { class: "btn", onclick: fn }, "Text"). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs | null = null,
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith("on") && typeof value === "function") {
        el.addEventListener(key.slice(2), value as EventListener);
      } else if (key === "class" || key === "style" || key.includes("-") || !(key in el)) {
        el.setAttribute(key, value === true ? "" : String(value));
      } else {
        (el as unknown as Record<string, unknown>)[key] = value;
      }
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

/** Same as h() for inline SVG markup. */
export function svg(markup: string, className = ""): HTMLElement {
  const span = document.createElement("span");
  span.className = `icon ${className}`.trim();
  span.innerHTML = markup;
  return span;
}

export function toast(message: string) {
  const el = h("div", { class: "toast" }, message);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 300);
  }, 1800);
}

/** Modal sheet. Returns a function that closes it. */
export function modal(content: HTMLElement, onClose?: () => void): () => void {
  const backdrop = h("div", { class: "modal-backdrop" });
  const box = h("div", { class: "modal card pop-in" }, content);
  backdrop.append(box);
  const close = () => {
    backdrop.remove();
    onClose?.();
  };
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });
  document.body.append(backdrop);
  return close;
}

export function confirmDialog(message: string, yes: string, no: string): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      close();
      resolve(v);
    };
    const close = modal(
      h(
        "div",
        { class: "stack" },
        h("p", { class: "modal-text" }, message),
        h(
          "div",
          { class: "row end" },
          h("button", { class: "btn ghost", onclick: () => finish(false) }, no),
          h("button", { class: "btn danger", onclick: () => finish(true) }, yes),
        ),
      ),
      () => finish(false),
    );
  });
}
