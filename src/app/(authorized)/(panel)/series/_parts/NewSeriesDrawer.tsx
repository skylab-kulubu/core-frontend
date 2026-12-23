'use client';

import { useEffect, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { seriesApi, type Series } from '@/lib/api/series';
import { teamsApi, type PublicTeam } from '@/lib/api/teams';
import { coreProblemMessage } from '@/lib/core-problems';
import { teamOptionLabel } from '@/lib/team-options';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useNotify } from '@/lib/ui/use-notify';

/** "Seri ekle": a name and its Owner team; the periods and the rules are on the page that opens. */
export function NewSeriesDrawer({
  open,
  setsUp,
  onClose,
  onCreated,
}: {
  open: boolean;
  /** The Teams the person may set up a Series for (seriesTeams). */
  setsUp: { everyTeam: boolean; teams: string[] };
  onClose: () => void;
  onCreated: (series: Series) => void;
}) {
  const notify = useNotify();
  const only = !setsUp.everyTeam && setsUp.teams.length === 1 ? setsUp.teams[0] : '';
  const [name, setName] = useState('');
  const [team, setTeam] = useState('');
  const [known, setKnown] = useState<PublicTeam[] | null>(null);
  const [teamsFailed, setTeamsFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Every Team's code and name; a Leader's own are known without it
  useEffect(() => {
    if (!open || known) return;
    let cancelled = false;
    setTeamsFailed(false);
    teamsApi
      .ownerTeams()
      .then((list) => {
        if (!cancelled) setKnown(list);
      })
      .catch(() => {
        if (!cancelled) setTeamsFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, known]);

  const label = (code: string) => {
    const found = known?.find((one) => one.team === code);
    return found ? teamOptionLabel(found) : code;
  };
  const options = setsUp.everyTeam ? (known ?? []).map((one) => one.team) : setsUp.teams;
  const owner = team || only;

  function close() {
    setName('');
    setTeam('');
    setError(null);
    onClose();
  }

  return (
    <Drawer open={open} onClose={close} title="Seri ekle" dirty={Boolean(name.trim() || team)}>
      <form
        className="space-y-3"
        noValidate
        onSubmit={async (submit) => {
          submit.preventDefault();
          if (!name.trim() || !owner) {
            setError(name.trim() ? 'Sahip ekibi seç.' : 'Ad gerekli.');
            return;
          }
          setError(null);
          setSaving(true);
          try {
            const created = await seriesApi.create({ ownerTeam: owner, name: name.trim() });
            notify.success('Seri eklendi');
            setName('');
            setTeam('');
            onCreated(created);
          } catch (cause) {
            setError(coreProblemMessage(cause, 'Seri eklenemedi'));
          } finally {
            setSaving(false);
          }
        }}
      >
        <label className="block space-y-1">
          <FieldLabel>Ad</FieldLabel>
          <Field value={name} maxLength={200} onChange={(change) => setName(change.target.value)} />
        </label>
        <div className="space-y-1">
          <label className="block space-y-1">
            <FieldLabel>Sahip ekip</FieldLabel>
            <Select
              value={owner}
              aria-describedby="series-owner-note"
              onChange={(change) => setTeam(change.target.value)}
            >
              <option value="">Seçiniz</option>
              {options.map((code) => (
                <option key={code} value={code}>
                  {label(code)}
                </option>
              ))}
            </Select>
          </label>
          <p id="series-owner-note" className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
            Sonradan değişmez. Seriye bu ekibin ve alt ekiplerinin yarışmaları bağlanır.
          </p>
        </div>
        {setsUp.everyTeam && teamsFailed ? (
          <p role="alert" className="text-destructive text-sm">
            Ekipler yüklenemedi; pencereyi kapatıp yeniden aç.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <SaveButton pending={saving}>Kaydet</SaveButton>
      </form>
    </Drawer>
  );
}
