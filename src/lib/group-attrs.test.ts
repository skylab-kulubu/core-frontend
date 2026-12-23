import {
  GROUP_TEXTS,
  buildGroupAttrs,
  competitionManagers,
  extraGroupAttrs,
  groupTextLength,
  groupTextProblem,
  isKnownGroupAttr,
  isRetiredGroupAttr,
  isTeamSettingAttr,
  isToggleOn,
  keptGroupAttrs,
} from './group-attrs';

describe('group attributes', () => {
  it('reads public listing as a toggle, not a typed key', () => {
    expect(isToggleOn({ public_listing: 'true' }, 'public_listing')).toBe(true);
    expect(isToggleOn({}, 'public_listing')).toBe(false);
  });

  it('treats description_en as a known field, not an extra key', () => {
    expect(isKnownGroupAttr('description_en')).toBe(true);
    expect(isKnownGroupAttr('slack_channel')).toBe(false);
  });

  it('reads who manages the Competitions as core does: members only on true', () => {
    expect(competitionManagers(undefined)).toBe('leaders');
    expect(competitionManagers({})).toBe('leaders');
    expect(competitionManagers({ team_competition_manage: 'false' })).toBe('leaders');
    expect(competitionManagers({ team_competition_manage: 'yes' })).toBe('leaders');
    expect(competitionManagers({ team_competition_manage: 'true' })).toBe('members');
    expect(competitionManagers({ team_competition_manage: ' TRUE ' })).toBe('members');
  });

  it('knows the Team setting and the retired one as attributes set elsewhere', () => {
    expect(isKnownGroupAttr('team_competition_manage')).toBe(true);
    expect(isTeamSettingAttr('team_competition_manage')).toBe(true);
    expect(isKnownGroupAttr('members_manage_competitors')).toBe(true);
    expect(isTeamSettingAttr('members_manage_competitors')).toBe(false);
    expect(isRetiredGroupAttr('members_manage_competitors')).toBe(true);
  });

  it('counts a text as core does: code points, the blanks around it aside', () => {
    expect(groupTextLength('  Işık 🚀 ')).toBe(6);
    expect(groupTextLength('')).toBe(0);
  });

  it('carries the logo, the Team settings and the retired value on a whole-map save', () => {
    expect(isKnownGroupAttr('logo_media_id')).toBe(true);
    expect(
      keptGroupAttrs({
        logo_media_id: 'm1',
        team_news_member_authoring: 'members',
        members_manage_competitors: 'false',
        display_name_tr: 'Web',
        slack_channel: '#weblab',
      }),
    ).toEqual({
      logo_media_id: 'm1',
      team_news_member_authoring: 'members',
      members_manage_competitors: 'false',
    });
    expect(keptGroupAttrs(undefined)).toEqual({});
  });

  it('keeps unknown keys as extras', () => {
    expect(
      extraGroupAttrs({
        public_listing: 'true',
        description_en: 'Web lab',
        slack_channel: '#weblab',
      }),
    ).toEqual({ slack_channel: '#weblab' });
  });

  it('refuses the text core would refuse', () => {
    const row = GROUP_TEXTS[0];
    expect(groupTextProblem(row, 'Yapay zekâ & 🚀')).toBeNull();
    expect(groupTextProblem(row, 'a'.repeat(65))).toBe(
      'Görünen ad (Türkçe) en çok 64 karakter olabilir.',
    );
    for (const bad of ['<b>', 'a > b', 'a\nb', 'a\u2028b', 'a\u202Eb']) {
      expect(groupTextProblem(row, bad)).toBe(
        'Görünen ad (Türkçe): satır sonu, < ve > gibi karakterler kullanılamaz.',
      );
    }
  });

  it('omits off toggles and empty texts so unset stays hidden', () => {
    expect(
      buildGroupAttrs({
        toggles: {
          public_listing: true,
          public_leaders: false,
          team_door_scan: false,
        },
        texts: {
          display_name_tr: 'Web Laboratuvarı',
          display_name_en: '',
          description_tr: '',
          description_en: '',
        },
        extra: { slack_channel: '#weblab' },
      }),
    ).toEqual({
      public_listing: 'true',
      display_name_tr: 'Web Laboratuvarı',
      slack_channel: '#weblab',
    });
  });
});
