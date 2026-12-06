import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { RichTextEditor, RichTextView } from './RichTextEditor';

describe('RichTextEditor', () => {
  it('opens the body with its toolbar', async () => {
    render(
      <RichTextEditor
        label="İçerik"
        value="<p>Merhaba <strong>kulüp</strong></p>"
        onChange={() => {}}
      />,
    );
    expect(await screen.findByRole('toolbar', { name: 'Biçim' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kalın' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'İçerik' })).toHaveTextContent('Merhaba kulüp'),
    );
  });

  it('says so when a link address is refused, and keeps the field open', async () => {
    const user = userEvent.setup();
    render(<RichTextEditor label="İçerik" value="<p>Merhaba</p>" onChange={() => {}} />);
    await user.click(await screen.findByRole('button', { name: 'Bağlantı' }));
    await user.type(screen.getByLabelText('Bağlantı adresi'), 'javascript:alert(1){Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu adres bağlanamaz');
    expect(screen.getByLabelText('Bağlantı adresi')).toHaveAttribute('aria-invalid', 'true');
  });

  it('draws only what the schema knows in the preview', async () => {
    const { container } = render(
      <RichTextView
        html={
          '<p onclick="alert(1)">a<script>alert(2)</script><a href="javascript:alert(3)">b</a></p>'
        }
      />,
    );
    await waitFor(() => expect(container).toHaveTextContent('a'));
    expect(container.innerHTML).not.toMatch(/onclick|<script|javascript:/);
  });

  it('puts a picture in only with its alternative text, uploaded once it has one', async () => {
    const user = userEvent.setup();
    URL.createObjectURL = jest.fn(() => 'blob:secilen');
    URL.revokeObjectURL = jest.fn();
    const page = 'https://cdn.example/news/m1/page.webp';
    const upload = jest.fn(async () => ({ id: 'm1', url: page }));
    const added = jest.fn();
    const change = jest.fn();
    render(
      <RichTextEditor
        label="İçerik"
        value="<p>Merhaba</p>"
        onChange={change}
        uploadImage={upload}
        onImageAdded={added}
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'Görsel ekle' }));
    await user.upload(
      screen.getByLabelText('Gövdeye eklenecek görsel'),
      new File(['x'], 'sahne.jpg', { type: 'image/jpeg' }),
    );
    await user.click(screen.getByRole('button', { name: 'Görseli ekle' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Görselde ne olduğunu yaz');
    expect(upload).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Görselin açıklaması (alt metin)'), 'Sahnede ekip');
    await user.click(screen.getByRole('button', { name: 'Görseli ekle' }));
    await waitFor(() => expect(added).toHaveBeenCalledWith({ id: 'm1', url: page }));
    expect(upload).toHaveBeenCalledWith(expect.objectContaining({ name: 'sahne.jpg' }));
    expect(change).toHaveBeenLastCalledWith(
      expect.stringContaining(`<img src="${page}" alt="Sahnede ekip">`),
    );
    expect(screen.queryByLabelText('Görselin açıklaması (alt metin)')).not.toBeInTheDocument();
  });

  it('offers no picture without a way to upload it', async () => {
    render(<RichTextEditor label="İçerik" value="" onChange={() => {}} />);
    await screen.findByRole('toolbar', { name: 'Biçim' });
    expect(screen.queryByRole('button', { name: 'Görsel ekle' })).not.toBeInTheDocument();
  });

  it('keeps a body picture with its text in the preview, and drops a picture without an address', async () => {
    const { container } = render(
      <RichTextView html='<p>a</p><img src="https://cdn.example/p.webp" alt="Ekip"><img alt="yok">' />,
    );
    await waitFor(() => expect(container.querySelectorAll('img')).toHaveLength(1));
    expect(container.querySelector('img')).toHaveAttribute('alt', 'Ekip');
  });
});
