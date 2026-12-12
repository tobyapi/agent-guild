import { useCallback } from 'react';
import { Dialog, Icon, reportError } from '@/shared/ui';
import { chatApi } from '../api';
import { loadLocalImage } from '../attachmentStore';
import { useImageSrc } from '../hooks/useAttachmentSrc';
import type { LocalImagePath } from '../model/localImagePaths';
import { t } from '../i18n';
import styles from './LocalImageView.module.css';

export interface LocalImageViewProps {
  image: LocalImagePath;
  agentId: string | null;
  revision?: string;
}

function pathName(path: string): string {
  return path.split(/[\\/]/).at(-1) || path;
}

/** 本文に書かれたローカル画像。パスの札、検査結果、サムネイルを一組で表示する。 */
export function LocalImageView({ image, agentId, revision }: LocalImageViewProps) {
  const read = useCallback((signal: AbortSignal) => loadLocalImage(image.path, agentId, signal), [image.path, agentId]);
  const view = useImageSrc<HTMLDivElement>(read, reportError, revision);
  const { src, status, open, ref } = view;
  const label = image.alt || pathName(image.path);
  return (
    <div ref={ref} className={styles.item}>
      <button
        type="button"
        className={styles.path}
        onClick={() => void chatApi.revealLocalFile(image.path, agentId).catch(reportError)}
        title={t('revealLocalImage', { path: image.path })}
      >
        <Icon name="image" className={styles.icon} />
        <span>{image.path}</span>
      </button>
      {!status && <span className={styles.status}>{t('localImageLoading')}</span>}
      {status && status !== 'ok' && (
        <button type="button" className={styles.status} onClick={view.retry}>
          <span>{status === 'notFound' ? t('localImageNotFound') : t('localImageUnsupported')}</span> ·{' '}
          {t('queueRetry')}
        </button>
      )}
      {!status && view.size && (
        <span className={styles.thumb} aria-hidden="true" style={{ height: view.size.height + 2 }} />
      )}
      {src && (
        <button
          type="button"
          className={styles.thumb}
          onClick={view.expand}
          aria-label={t('viewLarger', { name: label })}
          title={label}
        >
          <img src={src} alt={label} className={styles.image} onLoad={view.measure} />
        </button>
      )}
      {open && src && (
        <Dialog title={label} onClose={view.close} size="lg">
          <img src={src} alt={label} className={styles.full} />
        </Dialog>
      )}
    </div>
  );
}
