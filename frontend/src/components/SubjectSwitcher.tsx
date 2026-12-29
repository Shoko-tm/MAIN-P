import type { SubjectSlug } from '../types/api';

interface Props {
  subjects: { slug: SubjectSlug; title: string }[];
  value: SubjectSlug;
  onChange: (subject: SubjectSlug) => void;
}

export function SubjectSwitcher({ subjects, value, onChange }: Props) {
  return (
    <div className="subject-switch" role="group" aria-label="Предмет">
      {subjects.map(({ slug, title }) => (
        <button
          key={slug}
          type="button"
          data-subject={slug}
          aria-pressed={slug === value}
          onClick={() => onChange(slug)}
        >
          {title}
        </button>
      ))}
    </div>
  );
}
