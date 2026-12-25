import { render, screen } from '@testing-library/react';
import { BarChart, LineChart } from '@/components/chrome/PanelChart';

// The axis as the library is told to write it; "kendi" is its own short form ("1,4 B")
jest.mock('@skylab-kulubu/skylcn-ui/charts', () => {
  const Axis = ({ formatValue }: { formatValue?: (value: number) => string }) => (
    <p>{formatValue ? `[${[0, 0.5, 1, 1400].map(formatValue).join('|')}]` : 'kendi'}</p>
  );
  return { BarChart: Axis, LineChart: Axis, DonutChart: Axis };
});

describe.each([
  ['LineChart', (data: { label: string; count: number }[]) => <LineChart title="T" data={data} />],
  [
    'BarChart',
    (data: { label: string; count: number }[]) => <BarChart title="T" data={data} empty="Yok" />,
  ],
])('%s axis', (_, chart) => {
  it('writes counts under 10.000 whole, and no half', async () => {
    render(chart([{ label: '20 Ara', count: 1210 }]));
    expect(await screen.findByText('[0||1|1.400]')).toBeInTheDocument();
  });

  it('leaves larger ones to the short form', async () => {
    render(chart([{ label: '20 Ara', count: 12000 }]));
    expect(await screen.findByText('kendi')).toBeInTheDocument();
  });
});
