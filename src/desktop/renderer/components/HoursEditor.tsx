import { IconPlus, IconTrash } from '@tabler/icons-preact';
import { createDraftUid, WEEKDAYS } from '../config-model.js';
import type { HoursIntervalDraft, WeekdayKey, WeeklyHoursDraft } from '../config-model.js';

export interface HoursEditorProps {
  value: WeeklyHoursDraft;
  onChange(next: WeeklyHoursDraft): void;
}

export function HoursEditor({ value, onChange }: HoursEditorProps) {
  function toggleDay(day: WeekdayKey, open: boolean): void {
    const nextSlots: HoursIntervalDraft[] = open
      ? [{ uid: createDraftUid('int'), opensAt: '09:00', closesAt: '19:00' }]
      : [];
    onChange({ ...value, [day]: nextSlots });
  }

  function updateSlot(day: WeekdayKey, uid: string, field: 'opensAt' | 'closesAt', time: string): void {
    const nextSlots = value[day].map((slot) => (slot.uid === uid ? { ...slot, [field]: time } : slot));
    onChange({ ...value, [day]: nextSlots });
  }

  function addSlot(day: WeekdayKey): void {
    const current = value[day];
    const nextSlot: HoursIntervalDraft =
      current.length === 1 && current[0]?.closesAt === '19:00'
        ? { uid: createDraftUid('int'), opensAt: '14:00', closesAt: '19:00' }
        : { uid: createDraftUid('int'), opensAt: '14:00', closesAt: '18:00' };
    const adjustedFirst =
      current.length === 1 && current[0]?.opensAt === '09:00' && current[0]?.closesAt === '19:00'
        ? [{ ...current[0], closesAt: '12:30' }]
        : current;
    onChange({ ...value, [day]: [...adjustedFirst, nextSlot] });
  }

  function removeSlot(day: WeekdayKey, uid: string): void {
    const nextSlots = value[day].filter((slot) => slot.uid !== uid);
    onChange({ ...value, [day]: nextSlots });
  }

  return (
    <div class="hours-editor">
      {WEEKDAYS.map((day) => {
        const slots = value[day.key];
        const isOpen = slots.length > 0;
        return (
          <div key={day.key} class={`hours-day-row ${isOpen ? 'is-open' : ''}`}>
            <div class="hours-day-toggle">
              <label class="switch-row">
                <input
                  type="checkbox"
                  checked={isOpen}
                  onChange={(e) => toggleDay(day.key, e.currentTarget.checked)}
                />
                <span>{day.label}</span>
              </label>
            </div>

            {isOpen ? (
              <div class="hours-day-slots">
                {slots.map((slot, index) => (
                  <div key={slot.uid} class="hours-slot-row">
                    <span class="field-hint">{index === 0 ? 'De' : 'Y de'}</span>
                    <input
                      type="time"
                      class="input input-time"
                      aria-label={`${day.label} hora de apertura tramo ${index + 1}`}
                      value={slot.opensAt}
                      onInput={(e) => updateSlot(day.key, slot.uid, 'opensAt', e.currentTarget.value)}
                    />
                    <span class="field-hint">a</span>
                    <input
                      type="time"
                      class="input input-time"
                      aria-label={`${day.label} hora de cierre tramo ${index + 1}`}
                      value={slot.closesAt}
                      onInput={(e) => updateSlot(day.key, slot.uid, 'closesAt', e.currentTarget.value)}
                    />
                    <button
                      type="button"
                      class="btn btn-sm btn-ghost btn-icon"
                      title={slots.length === 1 ? `Cerrar ${day.label}` : 'Quitar este tramo'}
                      aria-label={slots.length === 1 ? `Cerrar ${day.label}` : 'Quitar este tramo'}
                      onClick={() => removeSlot(day.key, slot.uid)}
                    >
                      <IconTrash size={16} aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <div>
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    onClick={() => addSlot(day.key)}
                  >
                    <IconPlus size={15} aria-hidden="true" /> Agregar tramo (descanso / almuerzo)
                  </button>
                </div>
              </div>
            ) : (
              <div class="hours-closed-label">Cerrado todo el día</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
