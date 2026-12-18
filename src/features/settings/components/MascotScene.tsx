import type { CSSProperties, HTMLAttributes } from 'react';
import { isImageAvatar } from '@/shared/lib/avatar';
import { cx } from '@/shared/lib/cx';
import { currentLanguage } from '@/shared/i18n';
import type { MascotLayout, MascotPlacement } from '@/shared/theme/mascot';
import type { Scheme } from '@/shared/theme/types';
import { tAppearance as t } from '../i18n/appearance';
import styles from './MascotScene.module.css';
import spotlightStyles from './MascotSpotlight.module.css';

type Item = keyof MascotLayout;

/** 発言者スポットライト連動の見せ方（だれを映すかは avatar で渡す） */
export interface MascotSpotlight {
  /** いまの段階: 待機（いつものマスコット）・思案・実作業・完了の余韻 */
  phase: 'idle' | 'thinking' | 'working' | 'afterglow';
  /** 表情の絵がないときに、顔へ重ねる印（絵文字） */
  badge?: string;
}

export type MascotDragHandlers = Pick<
  HTMLAttributes<HTMLDivElement>,
  'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture'
>;

interface Props {
  avatar: string;
  fullBody?: boolean;
  layout: MascotLayout;
  scheme: Scheme;
  running: number;
  pending: number;
  dragHandlers?: (item: Item) => MascotDragHandlers;
  /** 発言者スポットライト連動がオンのときだけ渡す */
  spotlight?: MascotSpotlight;
  /** 動きを使わない（表現の豊かさが静寂）: 作業中の揺れも、入れ替わりの現れる動きもなし */
  calm?: boolean;
}

function placementStyle({ x, y, size }: MascotPlacement): CSSProperties {
  return { '--item-x': x / 100, '--item-y': y / 100, '--item-scale': size / 100 } as CSSProperties;
}

/** マスコットの絵。スポットライト連動では、絵や印が替わるたびに現れる動きをやり直す（key で作り直す） */
function MascotPicture({ avatar, spotlight, calm }: Pick<Props, 'avatar' | 'spotlight' | 'calm'>) {
  const appear = spotlight && !calm ? spotlightStyles.appear : undefined;
  const key = spotlight ? avatar : undefined;
  return (
    <span className={cx(styles.float, spotlight && spotlightStyles.stage)}>
      {isImageAvatar(avatar) ? (
        <img key={key} className={appear} src={avatar} alt="" draggable={false} />
      ) : (
        <span key={key} className={appear}>
          {avatar}
        </span>
      )}
      {spotlight?.badge && (
        <span key={`${avatar}\n${spotlight.badge}`} className={cx(spotlightStyles.badge, appear)} data-mascot-badge="">
          {spotlight.badge}
        </span>
      )}
    </span>
  );
}

export function MascotScene({
  avatar,
  fullBody,
  layout,
  scheme,
  running,
  pending,
  dragHandlers,
  spotlight,
  calm,
}: Props) {
  const numbers = new Intl.NumberFormat(currentLanguage());
  return (
    <div
      className={styles.scene}
      data-mascot-state={running ? 'working' : 'idle'}
      data-scheme={scheme}
      data-preview={dragHandlers ? '' : undefined}
      data-spotlight={spotlight?.phase}
      data-calm={calm ? '' : undefined}
    >
      <div
        className={styles.mascot}
        data-full-body={fullBody ? '' : undefined}
        style={placementStyle(layout.mascot)}
        aria-hidden="true"
        {...dragHandlers?.('mascot')}
      >
        <MascotPicture avatar={avatar} spotlight={spotlight} calm={calm} />
      </div>
      <div className={styles.cardSlot} style={placementStyle(layout.card)} {...dragHandlers?.('card')}>
        <section className={styles.card} aria-label={t('mascotChannel')} aria-hidden={dragHandlers ? undefined : true}>
          <div className={styles.heading}>
            <span className={styles.lamp} aria-hidden="true" />
            <strong>{t('mascotChannel')}</strong>
          </div>
          <dl className={styles.counts}>
            <div>
              <dt>{t('mascotRunning')}</dt>
              <dd>{numbers.format(running)}</dd>
            </div>
            <div>
              <dt>{t('mascotPending')}</dt>
              <dd>{numbers.format(pending)}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
