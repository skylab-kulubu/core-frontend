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
