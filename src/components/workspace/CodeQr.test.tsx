import { render, screen } from '@testing-library/react';
import React from 'react';
import { CodeQr } from '@/components/workspace/CodeQr';

it('draws the QR in the page, named for screen readers', () => {
  render(
    <CodeQr value="https://admin.example/my-work/check-in?code=482913" label="Yoklama QR kodu" />,
  );
  const qr = screen.getByRole('img', { name: 'Yoklama QR kodu' });
  expect(qr.tagName.toLowerCase()).toBe('svg');
  // Version 4 at medium correction, with a two-module border: 33 + 4
  expect(qr).toHaveAttribute('viewBox', '0 0 37 37');
  expect(qr.querySelector('path')?.getAttribute('d')).toMatch(/^M\d+ \d+h1v1h-1z/);
});
