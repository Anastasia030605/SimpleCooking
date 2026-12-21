import { Button } from '../../components/Button';
import type { CatalogUrlIssue } from './catalog-api-query';

const explanations: Record<CatalogUrlIssue['reason'], string> = {
  'unknown-product': 'Продукт отсутствует в справочнике.',
  'ambiguous-product': 'Название соответствует нескольким продуктам.',
  'invalid-product-id': 'В этой ссылке ожидается ID продукта.',
  'unsupported-version': 'Эта версия ссылки не поддерживается. Сбросьте фильтры, чтобы продолжить.',
  'products-required': 'Для применения условий нужен полный список продуктов.',
  'duplicate-parameter': 'В ссылке несколько значений одиночного параметра.',
  'invalid-parameter': 'Значение параметра выходит за допустимые ограничения.',
};

export function CatalogUrlIssues({ issues, onRemove }: { issues: CatalogUrlIssue[]; onRemove: (issue: CatalogUrlIssue) => void }) {
  return <div className="message-panel" role="alert">
    <h3>Проверьте условия ссылки</h3>
    <p>Условия не применены. Удалите неподходящее условие и при необходимости выберите продукт заново.</p>
    <ul>
      {issues.map((issue, index) => {
        const label = issue.field === 'include' ? `Содержит: ${issue.value}`
          : issue.field === 'exclude' ? `Не содержит: ${issue.value}` : `${issue.field}: ${issue.value}`;
        return <li key={`${issue.field}-${issue.value}-${index}`}>
          <p>{label || issue.field}. {explanations[issue.reason]}</p>
          {issue.reason !== 'unsupported-version' && issue.reason !== 'products-required' && (
            <Button type="button" variant="secondary" onClick={() => onRemove(issue)}
              aria-label={`Удалить условие «${label}»`}>Удалить условие</Button>
          )}
        </li>;
      })}
    </ul>
  </div>;
}
