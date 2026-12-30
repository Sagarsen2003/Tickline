import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { line, scaleLinear, extent } from "d3";
import { money, num, signed } from "../lib/client";

type Props = {
  data: number[];
  times?: number[];
  label: string;
  unit?: string;
  zone: string;
  freshness: string;
  previous: number;
  daily?: boolean;
  pct: number;
  large?: boolean;
  onInspect?: (index: number | null) => void;
};

const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));

export function Spark(props: Props) {
  return props.data.length < 2 ? <span>—</span> : <PriceLine {...props} />;
}

function PriceLine({
  data,
  times,
  label,
  unit,
  zone,
  freshness,
  previous,
  pct,
  large,
  daily,
  onInspect,
}: Props) {
  const id = useId().replaceAll(":", "");
  const plot = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const touch = useRef(false);
  const [selected, setSelected] = useState<number | null>(null);
  const active = selected !== null;
  const last = data.length - 1;
  const index = Math.min(selected ?? last, last);
  const { x, y, path } = useMemo(() => {
    const x = scaleLinear([0, data.length - 1], [1, 159]);
    const [min, max] = extent(data);
    const y = scaleLinear([min!, max!], [44, 4]);
    const path = line<number>()
      .x((_, i) => x(i))
      .y((v) => y(v))(data)!;
    return { x, y, path };
  }, [data]);
  const color =
    pct > 0 ? "var(--greenLine)" : pct < 0 ? "var(--redLine)" : "var(--muted)";
  const price = data[index];
  const change = (price / previous - 1) * 100;
  const value = unit ? money(price, unit) : num(price);
  const date = times?.[index];
  const time = date
    ? daily
      ? new Date(date).toISOString().slice(0, 10)
      : new Date(date).toLocaleTimeString("en-GB", {
          timeZone: zone,
          hour: "2-digit",
          minute: "2-digit",
          timeZoneName: "short",
        })
    : `Point ${index + 1} of ${data.length}`;
  const left = x(index) / 160;
  const top = y(price) / 52;
  const leftPct = left * 100 + "%";
  const topPct = top * 100 + "%";

  function inspect(i: number | null) {
    setSelected(i);
    onInspect?.(i);
  }
  function track(e: PointerEvent<HTMLSpanElement>) {
    const bounds = e.currentTarget.getBoundingClientRect();
    const position = (e.clientX - bounds.left) / bounds.width;
    inspect(clamp(Math.round(x.invert(position * 160)), last));
  }

  // Fixed positioning keeps the readout outside scrollable table clipping.
  useLayoutEffect(() => {
    const el = tip.current;
    if (!el || !plot.current) return;
    const rect = plot.current.getBoundingClientRect();
    const px = rect.left + rect.width * left;
    const py = rect.top + rect.height * top;
    const { width, height } = el.getBoundingClientRect();
    const above = py - height - 17;
    const below = py + 17;
    const horizontal =
      clamp(px - width / 2 - 8, window.innerWidth - width - 16) + 8;
    el.style.left = horizontal + "px";
    el.style.top = (above >= 8 ? above : below) + "px";
  });

  useEffect(() => {
    if (!active) return;
    const clear = () => {
      setSelected(null);
      onInspect?.(null);
    };
    const outside = (event: Event) => {
      if (!plot.current?.contains(event.target as Node)) clear();
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", clear, true);
    window.addEventListener("resize", clear);
    window.addEventListener("blur", clear);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", clear, true);
      window.removeEventListener("resize", clear);
      window.removeEventListener("blur", clear);
    };
  }, [active, onInspect]);

  return (
    <span
      ref={plot}
      className="spark"
      role="slider"
      tabIndex={0}
      aria-label={label + " intraday price"}
      aria-valuemin={1}
      aria-valuemax={data.length}
      aria-valuenow={index + 1}
      aria-valuetext={`${time}, ${value}, ${signed(change)}%, ${freshness}`}
      onPointerEnter={(e) => {
        if (e.pointerType !== "touch") track(e);
      }}
      onPointerMove={track}
      onPointerDown={(e) => {
        touch.current = e.pointerType === "touch";
        if (touch.current) e.currentTarget.setPointerCapture(e.pointerId);
        track(e);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "touch") inspect(null);
      }}
      onPointerCancel={() => inspect(null)}
      onClick={(e) => {
        if (touch.current && e.detail) e.stopPropagation();
      }}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) inspect(last);
      }}
      onBlur={() => inspect(null)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && active) {
          e.preventDefault();
          inspect(null);
          return;
        }
        const next: Record<string, number> = {
          ArrowLeft: index - 1,
          ArrowDown: index - 1,
          ArrowRight: index + 1,
          ArrowUp: index + 1,
          Home: 0,
          End: last,
        };
        if (Object.hasOwn(next, e.key)) {
          e.preventDefault();
          inspect(clamp(next[e.key], last));
        }
      }}
    >
      <svg viewBox="0 0 160 52" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor={color} stopOpacity=".24" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={path + "L159 52H1Z"} fill={"url(#" + id + ")"} />
        <path
          d={path}
          stroke={color}
          strokeWidth={large ? 2 : 1.65}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
      {active && (
        <>
          <span className="spark-guide" style={{ left: leftPct }} />
          <span className="spark-level" style={{ top: topPct }} />
          <span
            className="spark-dot"
            style={{ left: leftPct, top: topPct, background: color }}
          />
          <span className="spark-tip" ref={tip} role="tooltip">
            <span className="spark-meta">
              <span>{label}</span>
              <span>{time}</span>
            </span>
            <span className="spark-value">
              {value}
              <span className={change > 0 ? "gain" : change < 0 ? "loss" : ""}>
                {signed(change)}%
              </span>
            </span>
            <span className="spark-caption">
              {freshness} · vs previous close
            </span>
          </span>
        </>
      )}
    </span>
  );
}
