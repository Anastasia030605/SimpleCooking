import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { IngredientPicker } from './IngredientPicker';
import { getProductOptions } from './recipe-filters';

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const options = getProductOptions([{ id, name: 'Сладкий перец', aliases: ['Болгарский перец'] }]);

describe('Поиск продуктов независимо от ID', () => {
  it('согласует регистр ID справочника с нормализованными ID из URL', () => {
    expect(getProductOptions([{ id: id.toUpperCase(), name: 'Перец', aliases: [] }])[0].value).toBe(id);
  });
  it.each([' СЛАДКИЙ   пе ', 'болгарский'])('находит продукт по названию или синониму «%s», передавая в выбор ID', async (search) => {
    const onToggle = vi.fn();
    render(<IngredientPicker options={options} filters={{ included: [], excluded: [], mode: 'all' }} search={search}
      onSearchChange={vi.fn()} onModeChange={vi.fn()} onToggle={onToggle} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Содержит: Сладкий перец' }));
    expect(onToggle).toHaveBeenCalledWith('included', id);
  });

  it('не ищет по ID и оставляет выбранную плашку видимой вне результатов поиска', async () => {
    const onToggle = vi.fn();
    render(<IngredientPicker options={options} filters={{ included: [id], excluded: [], mode: 'all' }} search={id}
      onSearchChange={vi.fn()} onModeChange={vi.fn()} onToggle={onToggle} />);
    expect(screen.getByText('Ингредиенты не найдены. Измените или очистите поиск.')).toBeInTheDocument();
    const selected = screen.getByRole('group', { name: 'Содержит' });
    await userEvent.setup().click(within(selected).getByRole('button', { name: 'Снять условие «Содержит»: Сладкий перец' }));
    expect(onToggle).toHaveBeenCalledWith('included', id);
    expect(screen.getByLabelText('Найти ингредиент')).toHaveFocus();
  });
});
