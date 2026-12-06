import { renderHook, waitFor } from '@testing-library/react';
import { useTemplateBackgrounds } from '@/components/certificates/use-template-backgrounds';
import { certificatesApi } from '@/lib/api/certificates';
import { ProblemError } from '@/lib/api/core';
import { mediaApi } from '@/lib/api/media';

jest.mock('@/lib/api/media', () => ({ mediaApi: { get: jest.fn() } }));
jest.mock('@/lib/api/certificates', () => ({ certificatesApi: { assetPreview: jest.fn() } }));

const layout = (backgroundMediaId: string) => ({
  width: 1123,
  height: 794,
  orientation: 'landscape' as const,
  backgroundColor: '#fff',
  elements: [],
  backgroundMediaId,
});

beforeEach(() => {
  jest.clearAllMocks();
  URL.createObjectURL = jest.fn(() => 'blob:kucuk-resim');
  URL.revokeObjectURL = jest.fn();
});

describe('useTemplateBackgrounds', () => {
  it('draws a public Media from its address', async () => {
    (mediaApi.get as jest.Mock).mockResolvedValue({
      id: 'eski',
      type: 'image/svg+xml',
      url: 'https://cdn.example.test/files/eski.svg',
    });
    const { result } = renderHook(() => useTemplateBackgrounds([layout('eski')]));

    await waitFor(() =>
      expect(result.current.eski).toEqual({
        url: 'https://cdn.example.test/files/eski.svg',
        type: 'image/svg+xml',
      }),
    );
    expect(certificatesApi.assetPreview).not.toHaveBeenCalled();
  });

  it("draws a private certificate_asset small from core's asset route", async () => {
    (mediaApi.get as jest.Mock).mockRejectedValue(new ProblemError(404, 'Not Found'));
    (certificatesApi.assetPreview as jest.Mock).mockResolvedValue(
      new Blob(['png'], { type: 'image/png' }),
    );
    const { result, unmount } = renderHook(() => useTemplateBackgrounds([layout('ozel')]));

    await waitFor(() =>
      expect(result.current.ozel).toEqual({ url: 'blob:kucuk-resim', type: 'image/png' }),
    );
    expect(certificatesApi.assetPreview).toHaveBeenCalledWith('ozel', 600);
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:kucuk-resim');
  });

  it('keeps no picture core drew after the page closed', async () => {
    (mediaApi.get as jest.Mock).mockRejectedValue(new ProblemError(404, 'Not Found'));
    let draw: (blob: Blob) => void = () => undefined;
    (certificatesApi.assetPreview as jest.Mock).mockReturnValue(
      new Promise((resolve) => {
        draw = resolve;
      }),
    );
    const { unmount } = renderHook(() => useTemplateBackgrounds([layout('ozel')]));
    await waitFor(() => expect(certificatesApi.assetPreview).toHaveBeenCalled());
    unmount();
    draw(new Blob(['png'], { type: 'image/png' }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    const made = (URL.createObjectURL as jest.Mock).mock.results.map((result) => result.value);
    made.forEach((url) => expect(URL.revokeObjectURL).toHaveBeenCalledWith(url));
  });

  it('shows the page colour when core serves the private Media to no one here', async () => {
    (mediaApi.get as jest.Mock).mockResolvedValue({ id: 'ozel', type: 'image/png', url: '' });
    (certificatesApi.assetPreview as jest.Mock).mockRejectedValue(
      new ProblemError(404, 'Not Found'),
    );
    const { result } = renderHook(() => useTemplateBackgrounds([layout('ozel')]));

    await waitFor(() => expect(result.current.ozel).toBeNull());
  });
});
