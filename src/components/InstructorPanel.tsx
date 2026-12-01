import { Users, X } from 'lucide-react';
import type { ClassConfirmation, DojoClass } from '@/lib/supabase';
import { classHourRange, formatClassDate, initials } from '@/lib/format';

interface InstructorPanelProps {
  classes: DojoClass[];
  confirmations: ClassConfirmation[];
  onRemove: (confirmation: ClassConfirmation) => void;
}

export default function InstructorPanel({ classes, confirmations, onRemove }: InstructorPanelProps) {
  if (classes.length === 0) return null;

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gold-500 text-ink-950">
          <Users className="h-4 w-4" />
        </span>
        <div>
          <h2 className="font-display text-xl font-semibold text-ink-900">Lista del sensei</h2>
          <p className="text-sm text-ink-500">Alumnos confirmados por clase y horario</p>
        </div>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {classes.map((dojoClass) => {
          const list = confirmations.filter((c) => c.class_id === dojoClass.id);
          const { weekday, date } = formatClassDate(dojoClass.starts_at);
          return (
            <div
              key={dojoClass.id}
              className="rounded-xl border border-ink-200 bg-ink-50/60 p-4"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-semibold text-ink-900">{dojoClass.title}</h3>
                <span className="shrink-0 rounded-full bg-ink-950 px-2.5 py-0.5 text-xs font-semibold text-gold-400">
                  {classHourRange(dojoClass.starts_at)}
                </span>
              </div>
              <p className="mt-0.5 text-xs capitalize text-ink-500">
                {weekday} {date} · {list.length}/{dojoClass.max_capacity} alumnos
              </p>

              {list.length === 0 ? (
                <p className="mt-3 rounded-lg border border-dashed border-ink-300 bg-white px-3 py-4 text-center text-sm text-ink-400">
                  Nadie ha confirmado aún
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {list.map((c, i) => (
                    <li
                      key={c.id}
                      className="flex items-center gap-3 rounded-lg bg-white px-3 py-2"
                    >
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink-950 text-[10px] font-bold text-gold-400">
                        {initials(c.student_name)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink-800">
                        {c.student_name}
                      </span>
                      <span className="text-xs text-ink-400">#{i + 1}</span>
                      <button
                        type="button"
                        onClick={() => onRemove(c)}
                        title="Quitar de la lista"
                        className="rounded p-1 text-ink-300 transition hover:bg-vermilion-50 hover:text-vermilion-600"                      >
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
