import { WEEKDAYS_META } from '../domain/default-business-draft';
import type { HoursIntervalDraft, Weekday } from '../domain/types';
import { ActionButton } from './ActionButton';
import { StatusBadge } from './StatusBadge';

export interface HoursScheduleEditorProps {
  value: Record<Weekday, HoursIntervalDraft[]>;
  onChange: (next: Record<Weekday, HoursIntervalDraft[]>) => void;
}

export function HoursScheduleEditor({
  value,
  onChange,
}: HoursScheduleEditorProps) {
  const updateDay = (day: Weekday, slots: HoursIntervalDraft[]) => {
    onChange({
      ...value,
      [day]: slots,
    });
  };

  const addSlot = (day: Weekday) => {
    const existing = value[day];
    const nextDefault: HoursIntervalDraft =
      existing.length === 0
        ? { abreA: '09:00', cierraA: '18:00' }
        : { abreA: '14:00', cierraA: '19:00' };
    updateDay(day, [...existing, nextDefault]);
  };

  const updateSlot = (
    day: Weekday,
    index: number,
    patch: Partial<HoursIntervalDraft>,
  ) => {
    const next = value[day].map((slot, i) =>
      i === index ? { ...slot, ...patch } : slot,
    );
    updateDay(day, next);
  };

  const removeSlot = (day: Weekday, index: number) => {
    updateDay(
      day,
      value[day].filter((_, i) => i !== index),
    );
  };

  return (
    <div className="form-stack">
      {WEEKDAYS_META.map(({ key, label }) => {
        const slots = value[key];
        return (
          <div key={key} className="item-row-card">
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.5rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <strong>{label}</strong>
                {slots.length === 0 ? (
                  <StatusBadge tone="warning">Cerrado</StatusBadge>
                ) : (
                  <StatusBadge tone="success">
                    {slots.length} tramo{slots.length > 1 ? 's' : ''}
                  </StatusBadge>
                )}
              </div>
              <ActionButton
                variant="secondary"
                size="sm"
                onClick={() => addSlot(key)}
              >
                + Agregar tramo
              </ActionButton>
            </div>

            {slots.map((slot, idx) => (
              <div
                key={`${key}-${idx}`}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: '0.5rem',
                }}
              >
                <input
                  type="time"
                  className="form-input"
                  style={{ width: 'auto' }}
                  aria-label={`${label} tramo ${idx + 1} abre`}
                  value={slot.abreA}
                  onChange={(e) =>
                    updateSlot(key, idx, { abreA: e.target.value })
                  }
                />
                <span>a</span>
                <input
                  type="time"
                  className="form-input"
                  style={{ width: 'auto' }}
                  aria-label={`${label} tramo ${idx + 1} cierra`}
                  value={slot.cierraA}
                  onChange={(e) =>
                    updateSlot(key, idx, { cierraA: e.target.value })
                  }
                />
                <ActionButton
                  variant="ghost"
                  size="sm"
                  onClick={() => removeSlot(key, idx)}
                >
                  Quitar
                </ActionButton>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
