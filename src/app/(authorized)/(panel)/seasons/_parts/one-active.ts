import { seasonsApi, type Season } from '@/lib/api/seasons';
import { coreProblemMessage } from '@/lib/core-problems';
import type { ConfirmRequest } from '@/lib/ui/use-confirm';

const LIST = new Intl.ListFormat('tr-TR');
const names = (seasons: readonly Season[]) =>
  LIST.format(seasons.map((season) => `"${season.name}"`));

/**
 * The question before a season becomes active beside `others`, already active: yes saves it and
 * makes them passive. core has no one request for both. The new one goes first: if a later request
 * fails, the season asked for is active and the question stays, naming the ones left to try again,
 * where the other order could leave the club with no active season.
 */
export function oneActiveQuestion(
  others: readonly Season[],
  save: () => Promise<Season>,
  /** Runs once: after both, or when the reader leaves the question with only the season saved. */
  onSaved: (season: Season) => void,
): ConfirmRequest {
  const left = [...others];
  let saved: Season | null = null;
  let told = false;
  const tell = () => {
    if (!saved || told) return;
    told = true;
    onSaved(saved);
  };
  return {
    title: `${names(others)} pasif olsun mu?`,
    actionLabel: 'Pasif yap ve kaydet',
    destructive: false,
    onConfirm: async (answered) => {
      saved ??= await save();
      answered();
      while (left.length) {
        await seasonsApi.update(left[0].id, { active: false });
        left.shift();
        answered();
      }
      tell();
    },
    onCancel: tell,
    failure: (error) =>
      saved
        ? `Yıl kaydedildi; ${names(left)} pasif yapılamadı. Tekrar dene.`
        : coreProblemMessage(error, 'Kaydedilemedi'),
  };
}
