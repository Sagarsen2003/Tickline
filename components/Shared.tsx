import { useRef, useEffect, type ReactNode } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  Minus,
  X,
} from "lucide-react";
import { useState } from "react";
import { signed } from "../lib/client";

export function Logo({ name, url }: { name: string; url?: string | null }) {
  const [failed, fail] = useState("");
  const parts = name.trim().split(/\s+/);
  const initials = (
    parts.length > 1
      ? parts
          .slice(0, 2)
          .map((p) => Array.from(p)[0])
          .join("")
      : Array.from(name).slice(0, 2).join("")
  ).toUpperCase();
  return (
    <span
      className={url?.startsWith("/api/v1/marks/") ? "logo mark" : "logo"}
      aria-hidden
    >
      {url && url !== failed ? (
        <img
          alt=""
          loading="lazy"
          decoding="async"
          src={url}
          onError={() => fail(url)}
        />
      ) : (
        <b>{initials}</b>
      )}
    </span>
  );
}
export function Change({ n }: { n: number | null }) {
  const Icon = !n ? Minus : n > 0 ? ArrowUpRight : ArrowDownRight;
  return n === null ? (
    <span>—</span>
  ) : (
    <span className={"change " + (n > 0 ? "up" : n < 0 ? "down" : "")}>
      <Icon size={14} strokeWidth={2.4} />
      {signed(n)}%
    </span>
  );
}
export function Select({
  label,
  options,
  value,
  onChange,
  icon,
  placeholder,
}: {
  label: string;
  options: string[];
  value: string;
  onChange: (s: string) => void;
  icon?: ReactNode;
  placeholder?: string;
}) {
  return (
    <label className="select">
      {icon}
      <span>{value || placeholder}</span>
      <ChevronDown size={14} />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </label>
  );
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section>
        <div className="modalhead">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X size={19} />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
