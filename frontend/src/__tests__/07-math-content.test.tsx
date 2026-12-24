import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MathContent } from '../components/MathContent';

describe('AC-07.1: <MathContent /> offline KaTeX rendering and HTML sanitization', () => {
  it('renders inline $...$ and display $$...$$ formulas using KaTeX', () => {
    const { container } = render(
      <MathContent
        content={
          'Решите уравнение $x^2 + \\frac{1}{2} = 0$ и вычислите интеграл: $$\\int_0^1 x\\,dx = \\frac{1}{2}$$'
        }
      />,
    );

    const katexNodes = container.querySelectorAll('.katex');
    const displayNodes = container.querySelectorAll('.katex-display');
    expect(katexNodes.length).toBeGreaterThanOrEqual(2);
    expect(displayNodes.length).toBe(1);
    expect(container.textContent).toContain('Решите уравнение');
  });

  it('preserves safe FIPI HTML formatting while stripping XSS scripts and inline event handlers', () => {
    const malicious =
      '<p><b>Найдите</b> скорость <i>v</i><sub>0</sub>:</p>' +
      '<img src="/static/fipi_images/graph1.png" onerror="window.__xss=1" alt="График" />' +
      '<script>window.__xss=2</script>' +
      '<a href="javascript:alert(1)">Опасная ссылка</a>';

    const { container } = render(<MathContent content={malicious} />);

    expect(container.querySelector('b')?.textContent).toBe('Найдите');
    expect(container.querySelector('sub')?.textContent).toBe('0');
    expect(container.querySelector('script')).toBeNull();

    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('onerror')).toBeNull();

    const anchor = container.querySelector('a');
    if (anchor) {
      expect(anchor.getAttribute('href') ?? '').not.toContain('javascript:');
    }
  });

  it('gracefully handles malformed or unclosed TeX expressions without throwing', () => {
    expect(() =>
      render(<MathContent content="Незакрытая формула $\\frac{1}{2 и текст $a + b = c$" />),
    ).not.toThrow();
  });

  it('renders attached FIPI diagram images without duplicating images already present in HTML', () => {
    render(
      <MathContent
        content='<p>См. рисунок: <img src="/static/fipi_images/existing.png" alt="рис. 1" /></p>'
        images={['/static/fipi_images/existing.png', '/static/fipi_images/extra_diagram.png']}
      />,
    );

    const imgs = screen.getAllByRole('img');
    const srcs = imgs.map((el) => el.getAttribute('src'));
    expect(srcs.filter((s) => s === '/static/fipi_images/existing.png')).toHaveLength(1);
    expect(srcs).toContain('/static/fipi_images/extra_diagram.png');
  });

  it('renders Markdown images ![alt](url), bold **text**, and pipe tables without duplicating attached images', () => {
    const content = [
      '**ГРАФИКИ**',
      'А)',
      '![](/static/fipi_images/physics/11044D_2.png)',
      'Б)',
      '![График Б](/static/fipi_images/physics/11044D_3.png)',
      '',
      '| Сила тока | Мощность тока |',
      '| --- | --- |',
      '| $I_1$ | $P_1$ |',
    ].join('\n');

    const { container } = render(
      <MathContent
        content={content}
        images={[
          '/static/fipi_images/physics/11044D_1.png',
          '/static/fipi_images/physics/11044D_2.png',
          '/static/fipi_images/physics/11044D_3.png',
        ]}
      />,
    );

    expect(container.textContent).not.toContain('![](');
    expect(container.textContent).not.toContain('**ГРАФИКИ**');
    expect(container.querySelector('strong')?.textContent).toBe('ГРАФИКИ');

    const imgs = screen.getAllByRole('img');
    const srcs = imgs.map((el) => el.getAttribute('src'));
    expect(srcs.filter((s) => s === '/static/fipi_images/physics/11044D_2.png')).toHaveLength(1);
    expect(srcs.filter((s) => s === '/static/fipi_images/physics/11044D_3.png')).toHaveLength(1);
    expect(srcs.filter((s) => s === '/static/fipi_images/physics/11044D_1.png')).toHaveLength(1);

    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(table?.querySelectorAll('th')).toHaveLength(2);
    expect(table?.querySelectorAll('td')).toHaveLength(2);
  });
});
