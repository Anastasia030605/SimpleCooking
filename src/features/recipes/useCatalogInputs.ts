import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { parseMaxMinutes } from './catalog-query';

/** Локальный поиск продуктов и незавершённый ввод времени не становятся условиями запроса. */
export function useCatalogInputs(minutes: number | null, onMinutesChange: (minutes: number | null) => void,
  onReset: () => void, limit?: number) {
  const location = useLocation();
  const [ingredientSearch, setIngredientSearch] = useState('');
  const [draft, setDraft] = useState<{ key: string; value: string } | null>(null);
  if (draft && draft.key !== location.key) setDraft(null);
  const maxMinutes = draft?.key === location.key ? draft.value : String(minutes ?? '');
  const parsed = parseMaxMinutes(maxMinutes);
  const minutesError = maxMinutes !== '' && (parsed === null || (limit !== undefined && parsed > limit))
    ? limit === undefined ? 'Введите целое число больше нуля.' : `Введите целое число от 1 до ${limit}.`
    : undefined;

  function changeMaxMinutes(value: string): void {
    const next = parseMaxMinutes(value);
    if (value !== '' && (next === null || (limit !== undefined && next > limit))) {
      setDraft({ key: location.key, value });
      return;
    }
    setDraft(null);
    onMinutesChange(next);
  }
  function resetFilters(): void {
    setDraft(null);
    setIngredientSearch('');
    onReset();
  }
  return { maxMinutes, minutesError, ingredientSearch, setIngredientSearch, changeMaxMinutes, resetFilters };
}
