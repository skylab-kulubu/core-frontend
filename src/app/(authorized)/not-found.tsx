import { ErrorScenePage } from '@skylab-kulubu/skylcn-ui';
import { SearchButton } from '@/components/chrome/PageState';

/**
 * A missing page inside the chrome: the 404 scene, back to Özet, or search. The panel cannot tell
 * an address nobody has from a product the person may not open (core names neither), so it says
 * both, the same way.
 */
export default function AuthorizedNotFound() {
  return (
    <ErrorScenePage
      kind="notFound"
      href="/dashboard"
      as="div"
      title="Sayfa bulunamadı ya da erişimin yok"
      description=""
    >
      <SearchButton />
    </ErrorScenePage>
  );
}
