import { apiRequest } from '../../data/apiRequest';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { recipeApi } from '../../data/recipeApi';
import { useApiResource } from '../../data/useApiResource';
import { useCatalogProducts } from '../../data/useCatalogProducts';
import { AccountGate } from '../auth/AccountGate';
import { useAuth } from '../auth/AuthProvider';
import type { Recipe } from '../../domain/recipe';
import { Select } from '../../components/Select';
import { serverFormValues, toRecipeInput } from './server-recipe-form';
import type { ServerFormValues } from './server-recipe-form';
import { emptyIngredient, emptyStep, validateRecipe } from './recipe-form';
import type { FormErrors } from './recipe-form';

function RecipeEditor({ recipe }: { recipe?: Recipe }) {
  const [values, setValues] = useState(() => serverFormValues(recipe));
  const [recipeStatus, setRecipeStatus] = useState<'draft' | 'published'>(recipe?.status ?? 'published');
  const products = useCatalogProducts();
  const [errors, setErrors] = useState<FormErrors>({});
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const navigate = useNavigate();

  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [hint, setHint] = useState('');
  const uploaded = values.imageUrl.startsWith('/api/photos/');

  async function upload(file: File) {
    setPhotoError('');
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
      setPhotoError('Выберите JPEG, PNG или WebP размером до 8 МБ.');
      return;
    }
    setUploading(true);
    try {
      const encoded = await new Promise<string>((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('Не удалось прочитать файл.'));
        reader.readAsDataURL(file);
      });
      const photo = await apiRequest<{url:string; alt:string; tone:string}>('/api/photos',{
        method:'POST', body:JSON.stringify({file:encoded}),
      });
      setValues(current => ({
        ...current, imageUrl:photo.url,
        imageAlt:photo.alt || [current.title.trim(), 'На снимке преобладают ' + photo.tone + ' тона.'].filter(Boolean).join('. '),
      }));
      setHint(photo.alt ? 'Проверьте автоматическое описание и при необходимости исправьте его.' :
        'Черновик составлен по цветам и названию. Уточните, что видно на фотографии.');
      setErrors({});
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'Не удалось загрузить фото.');
    } finally { setUploading(false); }
  }

  function update<K extends keyof ServerFormValues>(key: K, value: ServerFormValues[K]) {
    setValues(current => ({ ...current, [key]: value }));
    setErrors({});
    setSaveError('');
  }
  function focusLater(id: string) {
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isSaving || uploading || products.status !== 'ready') return;
    const nextErrors = validateRecipe(values);
    for (const item of values.ingredients) {
      if (!products.products?.some(product => product.id === item.productId)) nextErrors[`name-${item.id}`] = 'Выберите продукт из справочника.';
    }
    setErrors(nextErrors);
    setSaveError('');
    if (Object.keys(nextErrors).length) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setIsSaving(true);
    try {
      const saved = await recipeApi.save(toRecipeInput(values, recipeStatus), recipe?.id);
      navigate(`/recipes/${encodeURIComponent(saved.recipe.id)}`, { state: { saved: true } });
    } catch (error) {
      setSaveError((error instanceof Error ? error.message : 'Не удалось сохранить рецепт.') + ' Введённые данные остались в форме.');
      setIsSaving(false);
    }
  }

  return (
    <div className="create-recipe-page">
      <header className="page-intro">
        <p className="eyebrow">Ваша кулинарная книга</p>
        <h1>{recipe ? 'Редактировать рецепт' : 'Новый рецепт'}</h1>
        <p>Поделитесь блюдом в общем каталоге. Поля со знаком * обязательны.</p>
      </header>
      <p className="form-notice">Опубликованные рецепты доступны всем. Черновики видны только вам.</p>
      {products.status === 'loading' && <p role="status">Загружаем справочник продуктов…</p>}
      {products.status === 'error' && <div className="message-panel"><p role="alert">{products.error?.message}</p><Button onClick={products.retry}>Повторить загрузку продуктов</Button></div>}
      <form ref={formRef} className="recipe-form" onSubmit={submit} noValidate>
        {Object.keys(errors).length > 0 && (
          <div role="alert" className="message-panel">Не удалось опубликовать рецепт. Исправьте отмеченные поля.</div>
        )}
        {saveError && <div role="alert" className="message-panel">{saveError}</div>}
        <section className="form-panel" aria-labelledby="basics-heading">
          <h2 id="basics-heading">О рецепте</h2>
          <Select label="Статус рецепта" value={recipeStatus} options={[{ value: 'published', label: 'Опубликован — доступен всем' }, { value: 'draft', label: 'Черновик — только для меня' }]} onChange={event => setRecipeStatus(event.target.value as 'draft' | 'published')} />
          <Input id="title" label="Название *" value={values.title} required error={errors.title} onChange={e => update('title', e.target.value)} />
          <Input id="category" label="Категория *" placeholder="Например, Завтраки" value={values.category} required error={errors.category} onChange={e => update('category', e.target.value)} />
          <div className="field">
            <label className="field__label" htmlFor="description">Описание (необязательно)</label>
            <textarea className="field__input" id="description" rows={3} value={values.description} onChange={e => update('description', e.target.value)} />
          </div>
          <div className="form-columns">
            <Input id="prepTimeMinutes" label="Подготовка, минут *" type="number" min="0" step="1" value={values.prepTimeMinutes} required error={errors.prepTimeMinutes} onChange={e => update('prepTimeMinutes', e.target.value)} />
            <Input id="cookTimeMinutes" label="Приготовление, минут *" type="number" min="0" step="1" value={values.cookTimeMinutes} required error={errors.cookTimeMinutes} onChange={e => update('cookTimeMinutes', e.target.value)} />
            <Input id="baseServings" label="Порции *" type="number" min="1" step="1" value={values.baseServings} required error={errors.baseServings} onChange={e => update('baseServings', e.target.value)} />
          </div>
          <Input type="file" label={values.imageUrl ? 'Заменить фотографию' : 'Загрузить фотографию'} accept="image/jpeg,image/png,image/webp"
            aria-describedby="photo-formats" disabled={uploading || isSaving} onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void upload(file);
            }} />
          <p id="photo-formats">JPEG, PNG или WebP до 8 МБ. После выбора файла появится черновик описания.</p>
          <p role="status">{uploading ? 'Загружаем фото и готовим описание…' : hint}</p>
          {photoError && <p role="alert">{photoError}</p>}
          {!uploaded && <Input id="imageUrl" label="Ссылка на фотографию (необязательно)" type="url" disabled={uploading} value={values.imageUrl} error={errors.imageUrl} onChange={e => update('imageUrl', e.target.value)} />}
          {uploaded && <img src={values.imageUrl} alt={values.imageAlt} style={{maxHeight:320,objectFit:'contain'}} />}
          {values.imageUrl && <Button type="button" variant="secondary" disabled={uploading || isSaving} onClick={() => {
            setValues(current => ({...current,imageUrl:'',imageAlt:''}));
            setPhotoError(''); setHint('Фотография убрана.'); setErrors({});
          }}>Убрать фотографию</Button>}
          <Input id="imageAlt" label={values.imageUrl.trim() ? 'Описание фотографии *' : 'Описание фотографии (если добавлена фотография)'} disabled={uploading} maxLength={1000} value={values.imageAlt} required={!!values.imageUrl.trim()} error={errors.imageAlt} onChange={e => update('imageAlt', e.target.value)} />
        </section>
        <section className="form-panel" aria-labelledby="ingredients-heading">
          <h2 id="ingredients-heading">Ингредиенты</h2>
          <p>Количество — на указанное число порций. Дроби можно записывать через запятую или точку.</p>
          {values.ingredients.map((item, index) => (
            <fieldset className="form-item" key={item.id}>
              <legend>Ингредиент {index + 1}</legend>
              <Select id={`name-${item.id}`} label="Продукт *" value={item.productId} required disabled={products.status !== 'ready'}
                aria-invalid={!!errors[`name-${item.id}`]} aria-describedby={errors[`name-${item.id}`] ? `name-${item.id}-error` : undefined}
                options={[{ value: '', label: 'Выберите продукт' }, ...(products.products ?? []).map(product => ({ value: product.id, label: product.name }))]}
                onChange={event => {
                  const product = products.products?.find(option => option.id === event.target.value);
                  update('ingredients', values.ingredients.map(i => i.id === item.id ? { ...i, productId: product?.id ?? '', name: product?.name ?? '' } : i));
                }} />
              {errors[`name-${item.id}`] && <p className="field__error" id={`name-${item.id}-error`}>{errors[`name-${item.id}`]}</p>}
              <Input label="Примечание к ингредиенту (необязательно)" value={item.note} onChange={event => update('ingredients', values.ingredients.map(i => i.id === item.id ? { ...i, note: event.target.value } : i))} />
              <label className="form-checkbox">
                <input type="checkbox" checked={item.toTaste} onChange={e => update('ingredients', values.ingredients.map(i => i.id === item.id ? { ...i, toTaste: e.target.checked } : i))} />
                По вкусу — без числового количества
              </label>
              {!item.toTaste && <div className="form-columns">
                <Input id={`amount-${item.id}`} label="Количество *" inputMode="decimal" value={item.amount} required error={errors[`amount-${item.id}`]} onChange={e => update('ingredients', values.ingredients.map(i => i.id === item.id ? { ...i, amount: e.target.value } : i))} />
                <Input id={`unit-${item.id}`} label="Единица измерения *" value={item.unit} required error={errors[`unit-${item.id}`]} onChange={e => update('ingredients', values.ingredients.map(i => i.id === item.id ? { ...i, unit: e.target.value } : i))} />
              </div>}
              <Button type="button" variant="secondary" disabled={values.ingredients.length === 1} aria-label={`Удалить ингредиент ${index + 1}`} onClick={() => {
                update('ingredients', values.ingredients.filter(i => i.id !== item.id));
                setAnnouncement(`Ингредиент ${index + 1} удалён.`);
                focusLater('add-ingredient');
              }}>Удалить ингредиент</Button>
            </fieldset>
          ))}
          <Button id="add-ingredient" type="button" variant="secondary" onClick={() => {
            const item = { ...emptyIngredient(), productId: '', note: '' };
            update('ingredients', [...values.ingredients, item]);
            focusLater(`name-${item.id}`);
          }}>Добавить ингредиент</Button>
        </section>
        <section className="form-panel" aria-labelledby="steps-heading">
          <h2 id="steps-heading">Приготовление</h2>
          {values.steps.map((step, index) => {
            const id = `text-${step.id}`;
            return <fieldset className="form-item" key={step.id}>
              <legend>Шаг {index + 1}</legend>
              <div className="field">
                <label className="field__label" htmlFor={id}>Что нужно сделать *</label>
                <textarea className="field__input" id={id} rows={3} required value={step.text}
                  aria-invalid={errors[id] ? true : undefined} aria-describedby={errors[id] ? `${id}-error` : undefined}
                  onChange={e => update('steps', values.steps.map(s => s.id === step.id ? { ...s, text: e.target.value } : s))} />
                {errors[id] && <p className="field__error" id={`${id}-error`}>{errors[id]}</p>}
              </div>
              <Button type="button" variant="secondary" disabled={values.steps.length === 1} aria-label={`Удалить шаг ${index + 1}`} onClick={() => {
                update('steps', values.steps.filter(s => s.id !== step.id));
                setAnnouncement(`Шаг ${index + 1} удалён.`);
                focusLater('add-step');
              }}>Удалить шаг</Button>
            </fieldset>;
          })}
          <Button id="add-step" type="button" variant="secondary" onClick={() => {
            const step = emptyStep();
            update('steps', [...values.steps, step]);
            focusLater(`text-${step.id}`);
          }}>Добавить шаг</Button>
        </section>
        <p className="visually-hidden" role="status">{announcement}</p>
        <Button type="submit" disabled={isSaving || uploading || products.status !== 'ready'}>{isSaving ? 'Сохранение…' : recipe ? 'Сохранить изменения' : recipeStatus === 'draft' ? 'Сохранить черновик' : 'Опубликовать рецепт'}</Button>
      </form>
    </div>
  );
}

function EditRecipeLoader({ id }: { id: string }) {
  const auth = useAuth();
  const resource = useApiResource<{ recipe: Recipe }>(`/api/recipes/${encodeURIComponent(id)}`, auth.user?.id);
  if (resource.status === 'loading') return <p role="status">Загружаем рецепт…</p>;
  if (resource.status === 'not-found') return <section><h1>Рецепт не найден</h1><Link to="/profile">Мои рецепты</Link></section>;
  if (resource.status === 'error') return <section className="message-panel"><h1>Не удалось открыть рецепт</h1><p role="alert">{resource.error}</p><Button onClick={resource.retry}>Повторить</Button></section>;
  const recipe = resource.data?.recipe;
  if (!recipe) return null;
  if (recipe.authorId !== auth.user?.id) return <section><h1>Редактирование недоступно</h1><p>Изменять рецепт может только его автор.</p></section>;
  return <RecipeEditor key={recipe.id} recipe={recipe} />;
}

export function ServerRecipeFormPage() {
  const { id } = useParams<{ id: string }>();
  return <AccountGate>{id ? <EditRecipeLoader key={id} id={id} /> : <RecipeEditor key="new" />}</AccountGate>;
}
