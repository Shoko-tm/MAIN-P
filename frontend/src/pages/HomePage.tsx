import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock3,
  FileCheck2,
  Hash,
  Layers3,
  Play,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { useSubjects } from '../context/SubjectsContext';
import type { SubjectSlug } from '../types/api';

const SUBJECT_COPY: Record<SubjectSlug, { short: string; description: string }> = {
  math_prof: {
    short: 'Математика',
    description: 'От базовых вычислений до задач с развёрнутым доказательством.',
  },
  physics: {
    short: 'Физика',
    description: 'Формулы, графики и последовательности с проверкой части балла.',
  },
};

export function HomePage() {
  const { subjects } = useSubjects();
  const navigate = useNavigate();
  const [variantCode, setVariantCode] = useState('');
  const [codeError, setCodeError] = useState('');

  const handleOpenVariant = (event: FormEvent) => {
    event.preventDefault();
    const normalized = variantCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,12}$/.test(normalized)) {
      setCodeError('Введите код варианта латинскими буквами и цифрами, без пробелов и символов.');
      return;
    }
    setCodeError('');
    navigate(`/v/${normalized}`);
  };

  return (
    <div className="home-page">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero-copy">
          <div className="home-edition">
            <span className="home-edition-mark" aria-hidden="true" />
            Открытая подготовка · ЕГЭ-2026
          </div>
          <h1 id="home-title">ЕГЭ — по номерам, а не наугад.</h1>
          <p className="home-lead">
            Решайте задания ФИПИ, собирайте собственные варианты и видьте, какие номера
            действительно стоит тренировать дальше.
          </p>
          <div className="home-actions">
            <Link to="/bank" className="ui-button ui-button-primary">
              Открыть банк заданий
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link to="/builder" className="ui-button ui-button-secondary">
              Собрать вариант
            </Link>
          </div>
          <div className="home-assurance" aria-label="Возможности платформы">
            <span><CheckCircle2 aria-hidden="true" /> Проверка по правилам ЕГЭ</span>
            <span><ShieldCheck aria-hidden="true" /> Работает офлайн</span>
          </div>
        </div>

        <div className="home-subject-sheet" aria-label="Выбор предмета">
          <div className="sheet-topline">
            <span>План подготовки</span>
            <span className="sheet-status">2 предмета</span>
          </div>
          <p className="sheet-intro">Выберите предмет — фильтр в банке уже будет настроен.</p>
          <div className="subject-links">
            {subjects.map((subject) => (
              <Link
                key={subject.slug}
                to={`/bank?subject=${subject.slug}`}
                className={`subject-link subject-link-${subject.slug}`}
              >
                <span className="subject-link-index" aria-hidden="true">
                  {subject.slug === 'math_prof' ? '∑' : 'φ'}
                </span>
                <span className="subject-link-copy">
                  <strong>{subject.title}</strong>
                  <span>{SUBJECT_COPY[subject.slug].description}</span>
                  <span className="subject-link-meta">
                    <span>{subject.total_kim_tasks} номеров КИМ</span>
                    <span><Clock3 aria-hidden="true" /> {subject.default_duration_min} мин</span>
                  </span>
                </span>
                <ArrowUpRight className="subject-link-arrow" aria-hidden="true" />
              </Link>
            ))}
          </div>
          <div className="sheet-footer" aria-hidden="true">
            <span>КИМ</span>
            <div>{Array.from({ length: 8 }, (_, index) => <i key={index} />)}</div>
            <span>2026</span>
          </div>
        </div>
      </section>

      <section className="home-workspace" aria-labelledby="workspace-title">
        <div className="home-section-heading">
          <h2 id="workspace-title">Всё для занятия — в одном месте</h2>
          <p>Начните с отдельной задачи или сразу соберите полноценный экзамен.</p>
        </div>

        <div className="home-workspace-grid">
          <div className="tool-list">
            <Link to="/bank" className="tool-row">
              <span className="tool-icon"><BookOpen aria-hidden="true" /></span>
              <span className="tool-copy">
                <strong>Тренировать задания</strong>
                <span>Фильтры по КИМ и КЭС, ответы, решения и критерии.</span>
              </span>
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link to="/builder" className="tool-row">
              <span className="tool-icon"><Layers3 aria-hidden="true" /></span>
              <span className="tool-copy">
                <strong>Собрать свой вариант</strong>
                <span>Полный КИМ или подборка слабых номеров, ссылка и QR для класса.</span>
              </span>
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link to="/progress" className="tool-row">
              <span className="tool-icon"><TrendingUp aria-hidden="true" /></span>
              <span className="tool-copy">
                <strong>История и прогресс</strong>
                <span>График баллов по пробникам, все попытки и темы для повторения.</span>
              </span>
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link to="/profile" className="tool-row">
              <span className="tool-icon"><BarChart3 aria-hidden="true" /></span>
              <span className="tool-copy">
                <strong>Перейти в профиль</strong>
                <span>Точность по номерам, история попыток и созданные варианты.</span>
              </span>
              <ArrowRight aria-hidden="true" />
            </Link>
          </div>

          <section className="variant-code-panel" aria-labelledby="variant-code-title">
            <Hash aria-hidden="true" className="variant-code-icon" />
            <h3 id="variant-code-title">Открыть работу по коду</h3>
            <p>Откройте работу, которую подготовил учитель или одноклассник.</p>
            <form onSubmit={handleOpenVariant} noValidate>
              <label htmlFor="home-variant-code">Код варианта</label>
              <div className="variant-code-input-row">
                <input
                  id="home-variant-code"
                  value={variantCode}
                  onChange={(event) => {
                    setVariantCode(event.target.value);
                    if (codeError) setCodeError('');
                  }}
                  placeholder="Например, K7P9M2"
                  autoComplete="off"
                  autoCapitalize="characters"
                  maxLength={12}
                  aria-describedby={codeError ? 'home-variant-code-error' : undefined}
                  aria-invalid={Boolean(codeError)}
                />
                <button type="submit" className="ui-button ui-button-primary">
                  Открыть вариант
                  <Play aria-hidden="true" />
                </button>
              </div>
              {codeError && (
                <p id="home-variant-code-error" className="form-error" role="alert">
                  {codeError}
                </p>
              )}
            </form>
          </section>
        </div>
      </section>

      <section className="home-method" aria-labelledby="method-title">
        <div>
          <h2 id="method-title">Не просто ответы, а понятный следующий шаг</h2>
          <p>Платформа связывает решение задач, экзаменационный режим и личную статистику.</p>
        </div>
        <div className="method-points">
          <div>
            <FileCheck2 aria-hidden="true" />
            <strong>Проверьте</strong>
            <span>Числа, последовательности и частичные баллы — сразу после ответа.</span>
          </div>
          <div>
            <Layers3 aria-hidden="true" />
            <strong>Соберите</strong>
            <span>Только нужные номера или полный вариант с экзаменационным таймером.</span>
          </div>
          <div>
            <BarChart3 aria-hidden="true" />
            <strong>Поймите</strong>
            <span>Какие темы закреплены, а какие номера стоит повторить.</span>
          </div>
        </div>
      </section>

      <footer className="home-footer">
        <span>ФИПИ Банк · Профильная математика и физика</span>
        <nav aria-label="Навигация в подвале">
          <Link to="/bank">Банк</Link>
          <Link to="/builder">Конструктор</Link>
          <Link to="/progress">Прогресс</Link>
          <Link to="/profile">Профиль</Link>
        </nav>
      </footer>
    </div>
  );
}
