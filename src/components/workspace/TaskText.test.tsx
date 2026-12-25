import { render, screen } from '@testing-library/react';
import React from 'react';
import { TaskText } from '@/components/workspace/TaskText';

it('draws the Markdown subset: paragraphs, lists, bold, links', () => {
  const { container } = render(
    <TaskText
      text={
        '**CNN** eğitimi.\nNotebook ZIP içinde.\n\n- veri kümesi\n- [rapor](https://example.com/rapor)\n\nKaynak: https://kaggle.com/c/ornek.'
      }
    />,
  );
  expect(screen.getByText('CNN').tagName).toBe('STRONG');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'rapor' })).toHaveAttribute(
    'href',
    'https://example.com/rapor',
  );
  // The sentence's full stop is not part of the address
  expect(screen.getByRole('link', { name: 'https://kaggle.com/c/ornek' })).toHaveAttribute(
    'href',
    'https://kaggle.com/c/ornek',
  );
  expect(container.querySelectorAll('br')).toHaveLength(1);
});

it('never reads HTML from the text', () => {
  const { container } = render(
    <TaskText text={'<img src=x onerror="alert(1)"> [x](javascript:alert(1))'} />,
  );
  expect(container.querySelector('img')).toBeNull();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(container).toHaveTextContent('<img src=x onerror="alert(1)">');
});

it('draws a block of code as it is written', () => {
  const code = [
    'class Model:',
    '    def __init__(self):',
    '',
    '        # **ağırlıklar**',
    '        self.w = "<b>1</b>"',
  ].join('\n');
  const { container } = render(
    <TaskText text={'Önce `a_b_c` yaz.\n```python\r\n' + code + '\n```\n- sonra çalıştır'} />,
  );
  const block = container.querySelector('pre');
  expect(block?.textContent).toBe(code);
  expect(block?.querySelector('strong, em, b')).toBeNull();
  // It scrolls inside itself, by the keyboard too
  expect(block).toHaveClass('overflow-x-auto');
  expect(block).toHaveAttribute('tabindex', '0');
  expect(screen.getByText('a_b_c').tagName).toBe('CODE');
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
});

it('closes a block of code only by a fence as long as the one that opened it', () => {
  const { container } = render(
    <TaskText text={'````\n```\n# tek satır\n```\n````\n\n```\n# kapanmadı'} />,
  );
  const blocks = [...container.querySelectorAll('pre')].map((block) => block.textContent);
  expect(blocks).toEqual(['```\n# tek satır\n```', '# kapanmadı']);
});

it('leaves backticks inside a line, and an empty block, alone', () => {
  const { container } = render(<TaskText text={'```x``` aynı satırda\n\n```\n```\n\n# Başlık'} />);
  expect(container.querySelector('pre')).toBeNull();
  expect(container).toHaveTextContent('aynı satırda');
  expect(screen.getByText('Başlık').tagName).toBe('P');
});
