import { t } from '../../i18n/index';

export interface MpPendingCard {
  id: string;
  actionId: string;
  questionId?: string;
  answers?: Record<string,string>;
  kind: 'confirm' | 'ask';
  headline: string;
  subline?: string;
  options: Array<{ key: string; label: string }>;
}

Component({
  properties: {
    items: {
      type: Array,
      value: [] as MpPendingCard[],
    },
  },
  data: {
    currentIdx: 0,
    approveOnceLabel: t('chat.approveOnce'),
    approveSessionLabel: t('chat.approveSession'),
    rejectLabel: t('chat.reject'),
    skipLabel: t('chat.skip'),
  },
  methods: {
    onPrev() {
      const idx = this.data.currentIdx;
      if (idx > 0) this.setData({ currentIdx: idx - 1 });
    },
    onNext() {
      const idx = this.data.currentIdx;
      if (idx + 1 < this.properties.items.length) {
        this.setData({ currentIdx: idx + 1 });
      }
    },
    onSelectOption(e: WechatMiniprogram.TouchEvent) {
      const choice = String(e.currentTarget.dataset.choice ?? '');
      const card = this.properties.items[this.data.currentIdx] as MpPendingCard | undefined;
      if (!card) return;
      this.setData({ currentIdx: 0 });
      this.triggerEvent('resolve', { id: card.id, choice });
    },
  },
});
