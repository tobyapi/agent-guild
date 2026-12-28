// 役割で決まる権限の共有の実例（contracts/behavior/role-permissions.json）を、名前で引く部品。
import cases from '../../contracts/behavior/role-permissions.json' with { type: 'json' };
import type { Permissions } from './protocol.ts';

/** レビュアーの権限に Web を足した人（本人の設定で足した人や、いまは無い発案者の保存値がこの組み合わせ） */
export const WEB_REVIEWER = 'Webも使うレビュアー';

/** その役割の人が、そのバックエンドで実際に使える操作 */
export function usableByRole(role: string, backend: string): Permissions {
  const web = role === WEB_REVIEWER;
  const { usable } = cases.find((example) => example.name === `${web ? 'レビュアー' : role} / ${backend}`)!;
  return web ? { ...usable, webSearch: true, webFetch: true } : usable;
}
