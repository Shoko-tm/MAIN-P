import { Link } from 'react-router-dom';
import { StudyDashboard } from '../components/StudyDashboard';
import { VariantCode } from '../components/VariantCode';
import { useAuth } from '../context/AuthContext';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock3,
  FileCheck2,
  Layers3,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { useSubjects } from '../context/SubjectsContext';
import { getSubjectMeta, isGrade5Scale, pluralizeSubjects } from '../utils/subjectMeta';

export function HomePage() {
  const { subjects } = useSubjects();
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="mx-auto max-w-5xl p-8">
        <div className="ui-panel p-6 text-sm text-ink-muted" role="status">
          Загружаем ваш план…
        </div>
      </div>
    );
  }
  if (user) return <StudyDashboard user={user} home />;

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
            <span>
              <CheckCircle2 aria-hidden="true" /> Проверка по правилам ЕГЭ
            </span>
            <span>
              <ShieldCheck aria-hidden="true" /> Работает офлайн
            </span>
          </div>
          <VariantCode />
        </div>

        <div className="home-subject-sheet" aria-label="Выбор предмета">
          <div className="sheet-topline">
            <span>Выберите предмет</span>
            <span className="sheet-status">{pluralizeSubjects(subjects.length)}</span>
          </div>

          <div className="subject-links">
            {subjects.map((subject) => {
              const meta = getSubjectMeta(subject.slug);
              return (
                <Link
                  key={subject.slug}
                  to={`/bank?subject=${subject.slug}`}
                  data-subject={subject.slug}
                  className={`subject-link subject-link-${subject.slug}`}
                >
                  <span className="subject-link-index" aria-hidden="true">
                    {meta.symbol}
                  </span>
                  <span className="subject-link-copy">
                    <strong>{subject.title}</strong>
                    <span>{meta.description}</span>
                    <span className="subject-link-meta">
                      <span>{subject.total_kim_tasks} номеров КИМ</span>
                      <span>
                        <Clock3 aria-hidden="true" /> {subject.default_duration_min} мин
                      </span>
                      {isGrade5Scale(subject) && <span>5-балльная шкала</span>}
                    </span>
                  </span>
                  <ArrowUpRight className="subject-link-arrow" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <section className="home-workspace" aria-labelledby="workspace-title">
        <div className="home-section-heading">
          <h2 id="workspace-title">Всё для занятия — в одном месте</h2>
          <p>Начните с отдельной задачи или сразу соберите полноценный экзамен.</p>
        </div>

        <div className="tool-list">
          <Link to="/bank" className="tool-row">
            <span className="tool-icon">
              <BookOpen aria-hidden="true" />
            </span>
            <span className="tool-copy">
              <strong>Тренировать задания</strong>
              <span>Фильтры по КИМ и КЭС, ответы, решения, файлы КЕГЭ и критерии.</span>
            </span>
            <ArrowRight aria-hidden="true" />
          </Link>
          <Link to="/builder" className="tool-row">
            <span className="tool-icon">
              <Layers3 aria-hidden="true" />
            </span>
            <span className="tool-copy">
              <strong>Собрать свой вариант</strong>
              <span>Полный КИМ или подборка слабых номеров, ссылка и QR для класса.</span>
            </span>
            <ArrowRight aria-hidden="true" />
          </Link>
          <Link to="/progress" className="tool-row">
            <span className="tool-icon">
              <TrendingUp aria-hidden="true" />
            </span>
            <span className="tool-copy">
              <strong>История и прогресс</strong>
              <span>График баллов по пробникам, все попытки и темы для повторения.</span>
            </span>
            <ArrowRight aria-hidden="true" />
          </Link>
          <Link to="/profile" className="tool-row">
            <span className="tool-icon">
              <BarChart3 aria-hidden="true" />
            </span>
            <span className="tool-copy">
              <strong>Перейти в профиль</strong>
              <span>Точность по номерам, история попыток и созданные варианты.</span>
            </span>
            <ArrowRight aria-hidden="true" />
          </Link>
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
            <span>Числа, слова, пары чисел и частичные баллы — сразу после ответа.</span>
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
        <span>ФИПИ Банк · Открытая подготовка к ЕГЭ-2026</span>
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
