"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import {
  faChevronLeft,
  faReceipt,
  faChevronRight,
  faSquarePlus,
  faTrophy,
  faUsers,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  overallPercent,
  progressTone,
  toneStyles,
} from "@/features/ventas/components/sales-progress";
import { personSummaryRow, totalSalesProgress } from "@/features/ventas/domain/sales-day-metrics";
import type {
  SalesDayData,
  SalesStaffMember,
} from "@/features/ventas/domain/types";
import { formatStoreTime } from "@/features/ventas/domain/daily-allocation";
import { visibleSellerCards } from "@/features/ventas/domain/seller-carousel";

type Progress = Parameters<typeof overallPercent>[0][number];

function money(value: number) {
  return new Intl.NumberFormat("es-PE", {
    style: "currency",
    currency: "PEN",
  }).format(value);
}

function clamp(percent: number) {
  return Math.min(100, Math.max(0, percent));
}

/**
 * Barra con % adentro; debajo, a la izquierda lo logrado y a la derecha la cuota.
 * El color sale del cumplimiento: el track usa el estilo "soft" del tono y el relleno `bg-current`.
 */
function QuotaBar({
  label,
  progress,
  large = false,
}: {
  label: string;
  progress: Progress;
  large?: boolean;
}) {
  const { percent, target } = progress;
  const style = toneStyles[progressTone(percent, target)];
  const width = clamp(percent);
  const inside = width >= 16;
  const text = target > 0 ? percent.toFixed(0) + "%" : "Sin cuota";

  return (
    <div className="min-w-0">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={target > 0 ? Math.round(width) : undefined}
        aria-valuetext={text}
        aria-valuemin={0}
        aria-valuemax={100}
        className={
          "relative overflow-hidden rounded-full " +
          (large ? "h-5" : "h-4") +
          " " +
          style.soft
        }
      >
        <div
          className="flex h-full items-center justify-end rounded-full bg-current pr-2 transition-[width] duration-700 motion-reduce:transition-none"
          style={{ width: width + "%" }}
        >
          {inside ? (
            <span className="text-[10px] font-semibold tabular-nums text-white">
              {text}
            </span>
          ) : null}
        </div>
        {!inside ? (
          <span
            className="absolute inset-y-0 flex items-center text-[10px] font-semibold tabular-nums"
            style={{ left: "calc(" + width + "% + 6px)" }}
          >
            {text}
          </span>
        ) : null}
      </div>

      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2 text-[10px] tabular-nums">
        <span className="text-slate-500">
          <span className="font-semibold text-slate-700">{label}</span>{" "}
          {money(progress.actual)}
        </span>
        <span className="shrink-0 text-slate-400">
          Cuota {target > 0 ? money(target) : "—"}
        </span>
      </div>
    </div>
  );
}

function Cell({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="min-w-0 px-1.5 text-center">
      <p className="truncate text-xs font-semibold tabular-nums text-slate-800">
        {value}
      </p>
      <p className="truncate text-[10px] text-slate-400">{label}</p>
    </div>
  );
}

export function SalesDayOverview({
  data,
  variant = "day",
  carousel = false,
  allowOperations = false,
  busy = false,
  onRegisterSale,
}: {
  data: SalesDayData;
  variant?: "day" | "pos";
  carousel?: boolean;
  allowOperations?: boolean;
  busy?: boolean;
  onRegisterSale?: (person: SalesStaffMember) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [navigation, setNavigation] = useState({ previous: false, next: false });
  const [visibleCount, setVisibleCount] = useState(1);
  const cardCount = Math.max(1, Math.min(visibleCount, data.staff.length, 4));
  const useCarousel = carousel && variant !== "pos";
  const configured = Boolean(data.journey?.configured);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || !useCarousel || !configured) return;
    const sync = () => {
      const style = window.getComputedStyle(track);
      const gap = parseFloat(style.columnGap) || 12;
      const width = track.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      const count = visibleSellerCards(width, data.staff.length, 260, gap);
      setVisibleCount(current => current === count ? current : count);
      const max = Math.max(0, track.scrollWidth - track.clientWidth);
      const previous = track.scrollLeft > 2;
      const next = track.scrollLeft < max - 2;
      setNavigation((current) => current.previous === previous && current.next === next ? current : { previous, next });
    };
    const observer = new ResizeObserver(sync);
    observer.observe(track);
    for (const card of Array.from(track.children)) observer.observe(card);
    track.addEventListener("scroll", sync, { passive: true });
    sync();
    return () => {
      observer.disconnect();
      track.removeEventListener("scroll", sync);
    };
  }, [useCarousel, configured, data.staff.length]);

  function moveCarousel(direction: number) {
    const track = trackRef.current;
    if (!track) return;
    const cards = track.querySelectorAll<HTMLElement>("article");
    if (!cards.length) return;
    const step = cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : cards[0].offsetWidth;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollBy({ left: direction * step, behavior: reducedMotion ? "auto" : "smooth" });
  }

  if (!data.journey?.configured) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Este día no llegó a configurarse con cuotas y equipo.
      </section>
    );
  }

  const team = overallPercent([
    data.teamProgress.amt,
    data.teamProgress.laminas,
    data.teamProgress.scPlus,
  ]);
  const teamStyle = toneStyles[progressTone(team.percent, team.target)];
  const isPos = variant === "pos";

  return (
    <div className={useCarousel ? "flex w-full min-w-0 flex-col gap-3" : "flex min-h-0 min-w-0 flex-1 flex-col gap-3"}>
      {/* Avance del equipo */}
      {!isPos ? <section className="shrink-0 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <div className="grid items-center gap-x-8 gap-y-4 lg:grid-cols-[auto_minmax(0,1fr)]">
          <div className="flex items-center gap-4">
            <span
              className={
                "grid size-12 shrink-0 place-items-center rounded-2xl " +
                teamStyle.soft
              }
            >
              <FontAwesomeIcon icon={faTrophy} />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">
                Avance del equipo
              </p>
              <div className="mt-0.5 flex items-center gap-2.5">
                <span className="text-3xl font-semibold tabular-nums leading-none text-slate-900">
                  {team.percent.toFixed(0)}%
                </span>
                <span
                  className={
                    "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors duration-500 " +
                    teamStyle.soft
                  }
                >
                  {teamStyle.label}
                </span>
              </div>
            </div>
          </div>

          <div className="grid gap-x-6 gap-y-3 md:grid-cols-3">
            <QuotaBar large label="AMT" progress={data.teamProgress.amt} />
            <QuotaBar
              large
              label="Láminas"
              progress={data.teamProgress.laminas}
            />
            <QuotaBar large label="SC+" progress={data.teamProgress.scPlus} />
          </div>
        </div>
      </section> : null}

      {/* El carrusel conserva la altura natural de las tarjetas. */}
      <section className={useCarousel ? "flex w-full min-w-0 flex-col" : "flex min-h-0 min-w-0 flex-1 flex-col"}>
        <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <FontAwesomeIcon icon={faUsers} className="text-slate-400" />
            Equipo comercial
          </div>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            <span className="text-xs text-slate-400">
              {data.sellerCount} vendedores con cuota
            </span>
            {useCarousel && (navigation.previous || navigation.next) ? (
              <div className="flex shrink-0 gap-1" role="group" aria-label="Navegación de colaboradores">
                <button type="button" aria-label="Colaborador anterior" disabled={!navigation.previous} onClick={() => moveCarousel(-1)} className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 enabled:hover:bg-slate-50 disabled:opacity-40">
                  <FontAwesomeIcon icon={faChevronLeft} className="text-[10px]" />
                </button>
                <button type="button" aria-label="Siguiente colaborador" disabled={!navigation.next} onClick={() => moveCarousel(1)} className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 enabled:hover:bg-slate-50 disabled:opacity-40">
                  <FontAwesomeIcon icon={faChevronRight} className="text-[10px]" />
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {useCarousel && (navigation.previous || navigation.next) ? <p className="mb-1 text-[11px] text-slate-400">Desliza para ver más colaboradores</p> : null}
        <div
          ref={useCarousel ? trackRef : undefined}
          role={useCarousel ? "region" : undefined}
          aria-label={useCarousel ? "Carrusel de colaboradores" : undefined}
          tabIndex={useCarousel ? 0 : undefined}
          className={useCarousel
            ? "relative flex w-full min-w-0 max-w-full snap-x snap-mandatory items-stretch gap-3 overflow-x-auto overscroll-x-contain px-0.5 pb-2"
            : isPos
              ? "flex flex-wrap gap-3"
              : "grid min-h-0 flex-1 grid-cols-1 auto-rows-max content-start gap-3 overflow-y-auto sm:grid-cols-2 lg:grid-cols-4"}
        >
          {data.staff.map((person) => {
            const total = totalSalesProgress(person.progress);
            const overall = person.sellsToday
              ? isPos ? total : overallPercent([
                person.progress.amt,
                person.progress.laminas,
                person.progress.scPlus,
              ])
              : { percent: 0, target: 0 };
            const style = toneStyles[progressTone(overall.percent, overall.target)];
            const row = personSummaryRow(person);

            return (
              <article
                key={person.id}
                style={useCarousel ? { flexBasis: `calc((100% - ${(cardCount - 1) * 0.75}rem) / ${cardCount})` } : undefined}
                className={`flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm ${useCarousel
                  ? "shrink-0 snap-start"
                  : isPos
                    ? "grow basis-full sm:basis-[calc((100%_-_0.75rem)/2)] lg:basis-[calc((100%_-_1.5rem)/3)] xl:basis-[calc((100%_-_2.25rem)/4)]"
                    : ""}`}
              >
                <div className="flex min-w-0 shrink-0 items-center gap-2.5">
                  <div className="relative shrink-0">
                    <div
                      className={
                        "grid size-10 place-items-center rounded-full bg-slate-50 text-xs font-semibold text-slate-700 ring-2 transition-colors duration-500 " +
                        style.ring
                      }
                    >
                      {person.initials}
                    </div>
                    <span
                      className={
                        "absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-white " +
                        (person.onShift ? "bg-emerald-500" : "bg-slate-300")
                      }
                      title={
                        person.onShift
                          ? "Jornada iniciada"
                          : "Jornada finalizada"
                      }
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className={`${useCarousel ? "break-words" : "truncate"} text-sm font-semibold text-slate-900`}>
                      {person.name}
                    </p>
                    <p className="truncate text-[11px] text-slate-400">
                      {person.minutesInStore !== null
                        ? person.scheduledTime +
                        " · " +
                        formatStoreTime(person.minutesInStore)
                        : person.onShift
                          ? "Jornada iniciada"
                          : data.journey?.status === "cerrada"
                            ? "Jornada cerrada"
                            : "Pendiente"}
                    </p>
                  </div>

                  {person.sellsToday ? (
                    <span
                      className={
                        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums transition-colors duration-500 " +
                        style.soft
                      }
                    >
                      {overall.percent.toFixed(0)}%
                    </span>
                  ) : null}
                </div>

                {person.sellsToday || (isPos && person.salesCount > 0) ? (
                  <div className="shrink-0 space-y-2">
                    <QuotaBar label="AMT" progress={person.progress.amt} />
                    <QuotaBar label="Láminas" progress={person.progress.laminas} />
                    <QuotaBar label="SC+" progress={person.progress.scPlus} />
                  </div>
                ) : (
                  <div className="grid min-h-16 flex-1 place-items-center rounded-xl border border-dashed border-slate-200 px-3 py-2 text-center text-xs text-slate-400">
                    No participa en la cuota de este día.
                  </div>
                )}

                <div className="grid shrink-0 grid-cols-3 gap-y-2 divide-x divide-slate-100 rounded-xl bg-slate-50 py-2">
                  {isPos ? (
                    <Cell label="TX" value={person.salesCount} />
                  ) : (
                    <>
                      <Cell label="Ventas" value={person.salesCount} />
                      <Cell label="Unidades" value={person.units} />
                      <Cell label="Venta" value={money(person.total)} />
                    </>
                  )}
                  <Cell label={isPos ? "TK PRO" : "TK prom."} value={money(row.avgTicket)} />
                  <Cell label="AR" value={row.ar === null ? "—" : row.ar.toFixed(1) + "%"} />
                  {!isPos ? <Cell label="ECO" value={row.eco === null ? "—" : row.eco.toFixed(1) + "%"} /> : null}
                </div>

                {useCarousel && data.journey ? (
                  <Link href={`/ventas/dia/${data.journey.id}/${person.id}`} className="inline-flex h-8 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-indigo-300 hover:bg-indigo-50" aria-label={`Ver ventas del día de ${person.name}`}>
                    <FontAwesomeIcon icon={faReceipt} className="text-[11px]"/> Ver ventas ({person.salesCount})
                  </Link>
                ) : null}
                {allowOperations ? (
                  <div className="mt-auto shrink-0">
                    <button
                      type="button"
                      disabled={
                        data.journey?.status !== "abierta" ||
                        !person.available ||
                        !person.sellsToday ||
                        !person.canSell ||
                        !person.active ||
                        person.employmentState !== "activo" ||
                        !person.onShift ||
                        busy
                      }
                      onClick={() => onRegisterSale?.(person)}
                      className="inline-flex h-8 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition hover:bg-indigo-700 active:scale-[0.98] disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <FontAwesomeIcon
                        icon={faSquarePlus}
                        className="text-[11px]"
                      />
                      Registrar venta
                    </button>
                  </div>
                ) : null}
              </article>
            );
          })}

          {data.staff.length === 0 ? (
            <div className="col-span-full w-full rounded-2xl border border-dashed border-slate-200 bg-white px-5 py-12 text-center text-sm text-slate-400">
              No se registró equipo para este día.
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
