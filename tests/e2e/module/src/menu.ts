import type { PanelModuleMenu } from '@skylab-kulubu/panel-modul';

const menu: PanelModuleMenu = {
  section: { id: 'notify', label: 'Notify' },
  async links(ctx) {
    const answer = await ctx.bff('/v1/me/access');
    if (!answer.ok) throw new Error(`access: ${answer.status}`);
    const { can } = (await answer.json()) as { can: Record<string, boolean> };
    return [
      { path: '/', label: 'Özet', icon: 'layout-dashboard' },
      { path: '/sends', label: 'Gönderimler', icon: 'send', badge: 3 },
      ...(can.people
        ? [{ path: '/people', label: 'Kişiler', icon: 'user-search', group: 'Yönetim' }]
        : []),
    ];
  },
};

export default menu;
