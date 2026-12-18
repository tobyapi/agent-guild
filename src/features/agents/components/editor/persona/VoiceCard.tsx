import { useLanguage } from '@/shared/i18n';
import type { VoiceMode } from '@/shared/lib/voice';
import { tVoice } from '../../../i18n/voice';
import type { CardBlock } from '../../../model/voiceCard';
import { useVoiceCard } from './useVoiceCard';
import styles from './VoiceCard.module.css';

/** カードの1段落。文面はすべて文字として出す（HTML として解釈しない） */
function Block({ block }: { block: CardBlock }) {
  switch (block.kind) {
    case 'heading':
      return <h4 className={styles.heading}>{block.text}</h4>;
    case 'paragraph':
      return <p className={styles.paragraph}>{block.text}</p>;
    case 'list':
      return (
        <ul className={styles.list}>
          {block.items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      );
    case 'code':
      return (
        <pre className={styles.code}>
          <code>{block.text}</code>
        </pre>
      );
  }
}

/** 文体のルールと例（開いたときに読み込む）。別名もここに出す */
export function VoiceCard({ mode }: { mode: VoiceMode }) {
  const language = useLanguage();
  const card = useVoiceCard(mode.id, language);
  return (
    <div className={styles.card} aria-busy={card.state === 'loading'}>
      {mode.aliases.length > 0 && (
        <p className={styles.aliases}>{tVoice('aliases', { aliases: mode.aliases.join(tVoice('aliasSeparator')) })}</p>
      )}
      {card.state === 'ready' ? (
        card.blocks.map((block, index) => <Block key={index} block={block} />)
      ) : (
        <p className={styles.status} role="status">
          {tVoice(card.state === 'loading' ? 'cardLoading' : 'cardFailed')}
        </p>
      )}
    </div>
  );
}
