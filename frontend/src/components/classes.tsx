import { AlertTriangle, ArrowRightLeft, Ban, CalendarRange, Lock, LockOpen, MapPin, Plus, User, Users } from "lucide-react";
import type { ReactNode } from "react";
import type { AnnotatedOffering, Offering, TimetableItem } from "../api";
import { audienceLabel, cx, DAYS, DAYS_SHORT, formatProfessor, KIND, timeRange, WEEK_LABEL, WEEK_RO } from "../lib/format";
import { Badge, KindPill } from "./ui";

export function StatusBadges({ item }: { item: TimetableItem }) {
  return (
    <>
      {item.status === "swap" && (
        <Badge tone="violet">
          <ArrowRightLeft className="size-3" /> Mutată aici
        </Badge>
      )}
      {item.status === "extra" && (
        <Badge tone="indigo">
          <Plus className="size-3" /> Suplimentară
        </Badge>
      )}
      {item.status === "moved" && <Badge>Mutată</Badge>}
      {item.conflict && (
        <Badge tone="rose">
          <AlertTriangle className="size-3" /> Suprapunere
        </Badge>
      )}
      {(item.mandatory || item.locked) && <MandatoryBadge />}
    </>
  );
}

export function MandatoryBadge() {
  return (
    <Badge tone="amber">
      <Lock className="size-3" /> Obligatoriu
    </Badge>
  );
}

/** A class inside the timetable (grid cell or day list). */
export function ClassCard({
  item,
  onClick,
  onToggleMandatory,
  compact,
}: {
  item: TimetableItem;
  onClick: () => void;
  /** Shown as a lock button on the student's own classes */
  onToggleMandatory?: (item: TimetableItem) => void;
  compact?: boolean;
}) {
  const s = item.session;
  const moved = item.status === "moved";
  const crossGroup = item.status === "swap" || item.status === "extra";
  const mandatory = !!item.mandatory;
  // Own classes and classes moved in / added from other groups; not the ghost of a moved-away class.
  const canToggle = !!onToggleMandatory && item.status !== "moved";
  return (
    <div className="group/card relative">
      <button
        onClick={onClick}
        className={cx(
          "w-full rounded-xl border-l-[3px] text-left transition-all hover:-translate-y-px hover:shadow-md focus-visible:outline-2 focus-visible:outline-indigo-500",
          compact ? "px-2.5 py-2" : "px-3.5 py-3",
          canToggle && (compact ? "pr-7" : "pr-11"),
          moved
            ? "border-dashed border-slate-300 bg-slate-50 opacity-60 hover:opacity-90 dark:border-white/20 dark:bg-white/[0.02]"
            : KIND[s.kind].card,
          item.conflict
            ? "ring-2 ring-rose-400/70 dark:ring-rose-500/50"
            : mandatory
              ? "ring-2 ring-amber-400 dark:ring-amber-400/70"
              : crossGroup && "ring-1 ring-violet-300 dark:ring-violet-500/40",
        )}
      >
        <div className="min-w-0">
          <div className={cx("font-semibold leading-tight", compact ? "text-[13px]" : "text-[15px]", moved && "line-through")}>
            {s.course}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-600 dark:text-slate-300">{KIND[s.kind].label}</span>
            {s.room && <span>· {s.room}</span>}
            {!s.every_week && <span title="Doar în acest tip de săptămână">· doar săpt. {WEEK_LABEL[s.week]}</span>}
          </div>
        </div>
        {!compact && s.professor && (
          <div className="mt-1.5 truncate text-xs text-slate-500 dark:text-slate-400">{formatProfessor(s.professor)}</div>
        )}
        {(crossGroup || moved) && (
          <div className="mt-1.5 truncate text-[11px] font-medium text-violet-600 dark:text-violet-300">
            {moved && item.moved_to
              ? `→ ${audienceLabel(item.moved_to)}, ${DAYS_SHORT[item.moved_to.day]} ${timeRange(item.moved_to)}`
              : `cu ${audienceLabel(s)}`}
          </div>
        )}
        {(item.conflict || crossGroup || mandatory || item.locked) && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            <StatusBadges item={item} />
          </div>
        )}
      </button>
      {canToggle && (
        <button
          onClick={() => onToggleMandatory!(item)}
          aria-pressed={mandatory}
          aria-label={
            mandatory
              ? `Elimină prezența obligatorie pentru ${s.course} (${KIND[s.kind].label})`
              : `Marchează ${s.course} (${KIND[s.kind].label}) ca prezență obligatorie`
          }
          title={mandatory ? "Prezență obligatorie — apasă pentru a elimina" : "Marchează ca prezență obligatorie"}
          className={cx(
            "absolute flex items-center justify-center rounded-lg transition focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-indigo-500",
            compact ? "top-1 right-1 size-6" : "top-2 right-2 size-8",
            mandatory
              ? "bg-amber-400 text-white shadow-sm hover:bg-amber-500 dark:bg-amber-500 dark:text-slate-900"
              : cx(
                  "text-slate-400 hover:bg-white/80 hover:text-amber-600 dark:hover:bg-white/10 dark:hover:text-amber-400",
                  // always visible on touch screens; revealed on hover with a mouse
                  "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100",
                ),
          )}
        >
          {mandatory ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
        </button>
      )}
    </div>
  );
}

export function OfferingMeta({ o, showDay = true }: { o: Offering; showDay?: boolean }) {
  return (
    <div className="mt-1 grid gap-1 text-xs text-slate-500 dark:text-slate-400">
      <div className="flex items-center gap-1.5">
        <CalendarRange className="size-3.5 shrink-0" />
        <span>
          {showDay && `${DAYS[o.day]}, `}
          {timeRange(o)} · {o.every_week ? "în fiecare săptămână" : `doar în săptămânile ${o.week === "odd" ? "impare" : "pare"} (${WEEK_RO[o.week]})`}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <Users className="size-3.5 shrink-0" />
        <span className="truncate">{audienceLabel(o)}</span>
      </div>
      {(o.room || o.professor) && (
        <div className="flex items-center gap-3">
          {o.room && (
            <span className="flex items-center gap-1.5">
              <MapPin className="size-3.5 shrink-0" />
              {o.room}
            </span>
          )}
          {o.professor && (
            <span className="flex min-w-0 items-center gap-1.5">
              <User className="size-3.5 shrink-0" />
              <span className="truncate">{formatProfessor(o.professor)}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** A class from another group, with its availability for the current student. */
export function OfferingRow({
  o,
  actions,
  ignoreConflictId,
}: {
  o: AnnotatedOffering;
  actions?: ReactNode;
  ignoreConflictId?: number;
}) {
  const conflicts = o.conflicts.filter((c) => c.id !== ignoreConflictId);
  const blockedBy = o.added_override_id ? [] : o.blocked_by;
  return (
    <div
      className={cx(
        "rounded-xl p-3 ring-1",
        o.added_override_id
          ? "bg-violet-50/60 ring-violet-200 dark:bg-violet-500/5 dark:ring-violet-500/30"
          : blockedBy.length
            ? "bg-slate-50 ring-slate-200 dark:bg-white/[0.02] dark:ring-white/10"
            : "bg-white ring-slate-200 dark:bg-white/[0.02] dark:ring-white/10",
      )}
    >
      <div className="flex items-start gap-3">
        <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", KIND[o.kind].dot)} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold">{o.course}</span>
            <KindPill kind={o.kind} />
            {o.added_override_id && <Badge tone="violet">În orarul tău</Badge>}
            {o.native && o.mandatory && <MandatoryBadge />}
            {o.locked && !o.native && (
              <Badge tone="amber">
                <Lock className="size-3" /> Obligatorie la grupa ta
              </Badge>
            )}
          </div>
          <OfferingMeta o={o} />
          {conflicts.length > 0 && blockedBy.length === 0 && (
            <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">
              <AlertTriangle className="size-3.5 shrink-0" />
              Se suprapune cu {conflicts.map((c) => `${c.course} (${KIND[c.kind].label})`).join(", ")}
            </div>
          )}
        </div>
      </div>
      {blockedBy.length > 0 ? (
        <div
          role="note"
          className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30"
        >
          <Ban className="mt-px size-3.5 shrink-0" />
          <span>
            <b>Indisponibilă:</b> se suprapune cu{" "}
            {blockedBy.map((b) => `${b.course} (${KIND[b.kind].label.toLowerCase()})`).join(", ")}, care{" "}
            {blockedBy.length === 1 ? "are" : "au"} prezență obligatorie.
          </span>
        </div>
      ) : (
        actions && <div className="mt-3 flex flex-wrap justify-end gap-2">{actions}</div>
      )}
    </div>
  );
}
