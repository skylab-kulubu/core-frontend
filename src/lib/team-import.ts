import type { TeamImport, TeamImportError } from '@/lib/api/competitions';

/** Why a row of a list of teams is refused (core docs/competitions.md "Teams from a list"). */
const ROW_PROBLEMS: Record<string, string> = {
  team_name_required: 'Takım adı yok',
  team_name_too_long: 'Takım adı 100 karakterden uzun',
  team_name_invalid: 'Takım adında geçersiz bir karakter var',
  team_name_taken: 'Bu adda bir takım zaten var',
  ticket_invalid: 'Bu e-postayla geçerli bilet bulunamadı',
  email_ambiguous:
    'Bu e-postayla birden çok bilet var; satırı sil, kişiyi sonra takımı düzenleyerek ekle',
  ticket_taken: 'Zaten yarışmada',
  duplicate_ticket: 'Yukarıdaki bir satırda da var',
};

export const teamRowProblem = ({ code }: TeamImportError) =>
  ROW_PROBLEMS[code] ?? 'Bu satır eklenemiyor';

/** The rows core answers by number alone, as they are in the list the reader gave. */
export function listLine(text: string, line: number): string {
  return text.replace(/\r\n?/g, '\n').split('\n')[line - 1]?.trim() ?? '';
}

export const memberCount = (found: TeamImport) =>
  found.teams.reduce((sum, team) => sum + team.members.length, 0);

/** Opens in Excel in Turkish as it is: a byte order mark, semicolons, the names of the columns. */
export const TEAM_LIST_SAMPLE = [
  '\ufeffTakım;E-posta',
  'Kediler;ada@example.com',
  'Kediler;bora@example.com',
  'Kaplanlar;cem@example.com',
  '',
].join('\r\n');
