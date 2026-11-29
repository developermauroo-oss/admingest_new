"use client";

import { useRef, useState } from "react";
import type { MonthlyCycleDetail } from "@/features/cuotas/domain/monthly-types";

type Seller = MonthlyCycleDetail["sellers"][number];

/** Hasta este número de vendedores se muestran todos en pantalla; por encima, carrusel. */
const MAX_FIXED = 4;

function money(value: number) {
  return new Intl.NumberFormat("es-PE", {
    style: "currency",
    currency: "PEN",
  }).format(value);
}

function pct(value: number | null) {
  return value === null ? "—" : value.toFixed(2) + "%";
}

/** Unidades siempre al entero superior (tolerancia para errores de coma flotante). */
function unitsUp(value: number) {
  return Math.max(0, Math.ceil(value - 1e-9));
}

/** Color según cumplimiento: <50 rojo · 50–79 ámbar · 80–99 verde · ≥100 verde oscuro. */
function tone(progress: number, hasTarget: boolean) {
  if (!hasTarget)
    return {
      bar: "bg-indigo-600",
      text: "text-slate-600",
      ring: "ring-indigo-300",
    };
  if (progress >= 100)
    return {
      bar: "bg-emerald-700",
      text: "text-emerald-700",
      ring: "ring-emerald-500",
    };
  if (progress >= 80)
    return {
      bar: "bg-emerald-500",
      text: "text-emerald-600",
      ring: "ring-emerald-400",
    };
  if (progress >= 50)
    return {
      bar: "bg-amber-600",
      text: "text-amber-700",
      ring: "ring-amber-400",
    };
  return { bar: "bg-rose-600", text: "text-rose-600", ring: "ring-rose-400" };
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-medium text-slate-500">
      {[
        ["bg-rose-600", "< 50%"],
        ["bg-amber-600", "50–79%"],
        ["bg-emerald-500", "80–99%"],
        ["bg-emerald-700", "≥ 100%"],
      ].map(([color, text]) => (
        <span key={text} className="inline-flex items-center gap-1">
          <span className={`size-2 rounded-full ${color}`} />
          {text}
        </span>
      ))}
    </div>
  );
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}

/** Columnas según la cantidad: las tarjetas siempre llenan el ancho, sin huecos. */
const fixedGrid: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 md:grid-cols-2",
  3: "grid-cols-1 lg:grid-cols-3",
  4: "grid-cols-1 md:grid-cols-2 xl:grid-cols-4",
};

/** Ancho de cada tarjeta en el carrusel (equivale a 1, 2, 3 o 4 visibles). */
const carouselItem =
  "w-[86%] shrink-0 snap-start sm:w-[calc(50%-0.5rem)] lg:w-[calc(33.333%-0.667rem)] xl:w-[calc(25%-0.75rem)]";

export function MonthlySellerTracking({
  cycle,
}: {
  cycle: MonthlyCycleDetail;
}) {
  const sellers = cycle.sellers;
  const count = sellers.length;
  const isCarousel = count > MAX_FIXED;

  const trackRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(true);

  function syncArrows() {
    const track = trackRef.current;
    if (!track) return;
    setCanPrev(track.scrollLeft > 4);
    setCanNext(track.scrollLeft + track.clientWidth < track.scrollWidth - 4);
  }

  function scrollPage(direction: 1 | -1) {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({
      left: direction * track.clientWidth,
      behavior: "smooth",
    });
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Avance por vendedor
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            La cuota individual se reparte según días planificados.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Legend />
          <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium tabular-nums text-slate-600">
            {count} {count === 1 ? "vendedor" : "vendedores"}
          </span>
          {isCarousel ? (
            <div className="flex items-center gap-1">
              <ArrowButton
                direction="prev"
                disabled={!canPrev}
                onClick={() => scrollPage(-1)}
              />
              <ArrowButton
                direction="next"
                disabled={!canNext}
                onClick={() => scrollPage(1)}
              />
            </div>
          ) : null}
        </div>
      </div>

      {count === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center text-sm text-slate-400">
          El ciclo no tiene vendedores distribuidos.
        </div>
      ) : isCarousel ? (
        <div
          ref={trackRef}
          onScroll={syncArrows}
          className="flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {sellers.map((seller) => (
            <div key={seller.id} className={`${carouselItem} flex`}>
              <SellerCard seller={seller} />
            </div>
          ))}
        </div>
      ) : (
        <div className={`grid gap-4 ${fixedGrid[count]}`}>
          {sellers.map((seller) => (
            <SellerCard key={seller.id} seller={seller} />
          ))}
        </div>
      )}
    </section>
  );
}

function ArrowButton({
  direction,
  disabled,
  onClick,
}: {
  direction: "prev" | "next";
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={direction === "prev" ? "Anteriores" : "Siguientes"}
      className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
    >
      <svg
        viewBox="0 0 20 20"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {direction === "prev" ? (
          <path d="M12.5 4.5 7 10l5.5 5.5" />
        ) : (
          <path d="M7.5 4.5 13 10l-5.5 5.5" />
        )}
      </svg>
    </button>
  );
}

function SellerCard({ seller }: { seller: Seller }) {
  const amtMissing = seller.targets.amt - seller.actuals.amt;
  const tradeTarget = unitsUp(seller.targets.tradeInUnits);
  const tradeProgress =
    tradeTarget > 0 ? (seller.actuals.tradeInUnits / tradeTarget) * 100 : null;
  const ratio = (actual: number | null, target: number) =>
    actual !== null && target > 0 ? (actual / target) * 100 : null;

  return (
    <article className="flex w-full flex-col rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center gap-3 border-b border-slate-100 p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-slate-900 text-xs font-semibold text-white">
          {initials(seller.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">
            {seller.name}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">{seller.role}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-bold tabular-nums text-slate-800">
            {seller.days} d
          </p>
          <p className="text-[10px] tabular-nums text-slate-400">
            {seller.share.toFixed(1)}% del equipo
          </p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 p-4">
        {/* AMT */}
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            AMT
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {money(seller.actuals.amt)}
            <span className="ml-1.5 text-sm font-medium text-slate-400">
              / {money(seller.targets.amt)}
            </span>
          </p>
          <div className="mt-2">
            <ProgressBar
              actual={seller.actuals.amt}
              target={seller.targets.amt}
            />
          </div>
          <p
            className={`mt-1.5 text-xs font-medium tabular-nums ${
              seller.targets.amt > 0 && amtMissing <= 0
                ? "text-emerald-600"
                : "text-slate-500"
            }`}
          >
            {seller.targets.amt <= 0
              ? "Sin cuota definida"
              : amtMissing > 0
                ? "Faltan " + money(amtMissing)
                : "Cuota superada en " + money(Math.abs(amtMissing))}
          </p>
        </div>

        {/* Líneas */}
        <div className="space-y-3 border-t border-slate-100 pt-4">
          <Line label="HHP FP" actual={seller.actuals.hhpFp} target={seller.targets.hhpFp} />
          <Line label="HHP MASS" actual={seller.actuals.hhpMass} target={seller.targets.hhpMass} />
          <Line label="TABS" actual={seller.actuals.tabs} target={seller.targets.tabs} />
          <Line label="ACC" actual={seller.actuals.acc} target={seller.targets.acc} />
          <Line label="SC+" actual={seller.actuals.scPlus} target={seller.targets.scPlus} />
          <Line label="Láminas" actual={seller.actuals.laminas} target={seller.targets.laminas} />
        </div>

        {/* Gestión */}
        <div className="mt-auto border-t border-slate-100 pt-4">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Gestión
          </p>
          <div className="grid grid-cols-3 gap-2">
            <Tile
              label="AR"
              value={pct(seller.actuals.arPct)}
              sub={"Meta " + seller.targets.arPct.toFixed(2) + "%"}
              progress={ratio(seller.actuals.arPct, seller.targets.arPct)}
            />
            <Tile
              label="ECO"
              value={pct(seller.actuals.ecoPct)}
              sub={"Meta " + seller.targets.ecoPct.toFixed(2) + "%"}
              progress={ratio(seller.actuals.ecoPct, seller.targets.ecoPct)}
            />
            <Tile
              label="Trade-in"
              value={String(seller.actuals.tradeInUnits)}
              sub={"de " + tradeTarget + " und."}
              progress={tradeProgress}
            />
          </div>
        </div>
      </div>
    </article>
  );
}

/** Barra con el % de avance dentro (o junto al relleno si es muy corto). */
function ProgressBar({
  actual,
  target,
  small = false,
}: {
  actual: number;
  target: number;
  small?: boolean;
}) {
  const hasTarget = target > 0;
  const progress = hasTarget ? (actual / target) * 100 : 0;
  const width = Math.min(Math.max(progress, 0), 100);
  const color = tone(progress, hasTarget);
  const empty = width <= 0;
  const label = hasTarget ? progress.toFixed(1) + "%" : "Sin cuota";
  const inside = hasTarget && width >= (small ? 20 : 16);
  const text = small ? "text-[10px]" : "text-xs";

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(width)}
      className={`relative overflow-hidden rounded-full bg-slate-100 ${
        small ? "h-4" : "h-6"
      }`}
    >
      <div
        className={`flex h-full items-center justify-end rounded-full transition-all ${
          inside ? "pr-2" : ""
        } ${empty ? "hidden" : ""} ${color.bar}`}
        style={{ width: width + "%" }}
      >
        {inside ? (
          <span className={`${text} font-bold tabular-nums text-white`}>
            {label}
          </span>
        ) : null}
      </div>
      {!inside ? (
        <span
          className={`absolute inset-y-0 flex items-center ${text} font-bold tabular-nums ${color.text}`}
          style={{ left: `calc(${width}% + 8px)` }}
        >
          {label}
        </span>
      ) : null}
    </div>
  );
}

function Line({
  label,
  actual,
  target,
}: {
  label: string;
  actual: number;
  target: number;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-slate-600">{label}</span>
        <span className="tabular-nums">
          <b className="text-sm font-bold text-slate-900">{money(actual)}</b>
          <span className="text-xs text-slate-400"> / {money(target)}</span>
        </span>
      </div>
      <div className="mt-1">
        <ProgressBar actual={actual} target={target} small />
      </div>
    </div>
  );
}

function Tile({
  label,
  value,
  sub,
  progress,
}: {
  label: string;
  value: string;
  sub: string;
  progress: number | null;
}) {
  const valueColor =
    progress === null ? "text-slate-900" : tone(progress, true).text;

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-center">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className={`mt-0.5 text-base font-bold tabular-nums ${valueColor}`}>
        {value}
      </p>
      <p className="text-[10px] tabular-nums text-slate-400">{sub}</p>
    </div>
  );
}