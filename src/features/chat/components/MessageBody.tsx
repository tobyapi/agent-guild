import { useCallback, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/shared/lib/cx';
import { Dialog } from '@/shared/ui';
import { handleLinkClick } from '../hooks/linkClicks';
import { createRenderCache } from '../hooks/useMessageRenderer';
import { findEmbeds } from '../model/embeds';
import type { Embed } from '../model/embeds';
import { findLocalImagePaths, type LocalImagePath } from '../model/localImagePaths';
import { BodyMediaView } from './BodyMediaView';
import { CodeCopyButton } from './CodeCopyButton';
import { LocalImageView } from './LocalImageView';
import { MermaidDiagram } from './MermaidDiagram';
import markdownStyles from './Markdown.module.css';
import codeStyles from './MarkdownCode.module.css';
import emoteStyles from './MarkdownEmote.module.css';
import styles from './BodyEmbeds.module.css';

const NO_EMBEDS: Embed[] = [];

// パスと代替テキストだけを保持。画像本体・差し込み先は表示ごとに取得する。
const cachedPaths = createRenderCache<LocalImagePath[]>(1024 * 1024, (images) =>
  images.reduce((sum, image) => sum + image.path.length + image.alt.length + 32, 0),
);

function imagePaths(content: string, agentId: string | null) {
  // 起点なしと任意の ID を区別し、ID 中の区切り文字が本文と混ざらないよう長さを付ける。
  const origin = agentId === null ? '-' : `${agentId.length}:${agentId}`;
  return cachedPaths(origin + content, () => findLocalImagePaths(content, agentId));
}

interface Viewing {
  src: string;
  alt: string;
}

export interface MessageBodyProps {
  content: string;
  render: (content: string) => string;
  /** 人間なら null。相対パスの起点を Rust 側で決めるための発言者 ID */
  agentId?: string | null;
}

/**
 * 本文（Markdown をサニタイズした HTML）。リンクのクリックは OS に渡す。
 * HTML の中の差し込み口（コードブロック・mermaid・画像・動画）には、React の部品をポータルで差し込む。
 */
export function MessageBody({ content, render, agentId = null }: MessageBodyProps) {
  const html = useMemo(() => render(content), [render, content]);
  const localImages = useMemo(() => imagePaths(content, agentId), [content, agentId]);
  const [embeds, setEmbeds] = useState(NO_EMBEDS);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  // HTML が変わると key で要素ごと作り直すので、そのたびに差し込み口を読み直す
  const attach = useCallback((node: HTMLDivElement | null) => {
    const found = node ? findEmbeds(node) : NO_EMBEDS;
    setEmbeds(found.length === 0 ? NO_EMBEDS : found);
  }, []);
  const view = useCallback((src: string, alt: string) => setViewing({ src, alt }), []);

  return (
    <>
      <div
        key={html}
        ref={attach}
        className={cx(markdownStyles.markdown, codeStyles.code, emoteStyles.emotes)}
        onClick={handleLinkClick}
        onAuxClick={handleLinkClick}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {localImages.length > 0 && (
        <div className={styles.localImages}>
          {localImages.map((image) => (
            <LocalImageView key={image.path} image={image} agentId={agentId} revision={content} />
          ))}
        </div>
      )}
      {embeds.map((embed, index) => createPortal(<EmbedView embed={embed} onView={view} />, embed.target, index))}
      {viewing && (
        <Dialog title={viewing.alt} onClose={() => setViewing(null)} size="lg">
          <img src={viewing.src} alt={viewing.alt} className={styles.full} referrerPolicy="no-referrer" />
        </Dialog>
      )}
    </>
  );
}

function EmbedView({ embed, onView }: { embed: Embed; onView: (src: string, alt: string) => void }) {
  if (embed.kind === 'code') return <CodeCopyButton source={embed.source} />;
  if (embed.kind === 'mermaid') return <MermaidDiagram source={embed.source} host={embed.target} />;
  return <BodyMediaView media={embed.media} alt={embed.alt} onView={onView} />;
}
