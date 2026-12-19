import { X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import type { ReactNode } from "react";

export function Dialog({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? "tb wide" : "tb"}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="tb-row tb-title">
        <strong>{title}</strong>
        <button title="Закрыть" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Progress({ text }: { text: string }) {
  return (
    <div role="status" className="tb-progress">
      <progress /> {text}
    </div>
  );
}
