// 見た目の区分: 札・印・チップの色の名前と、人間の印。
import type { TemplateAccent } from '@/shared/types/domain';

/** 印・チップで人間を表す色の名前（トークン --kind-human） */
export const HUMAN_ACCENT = 'human';

/** 札・印・チップの色の名前（トークン --kind-<名前>。テンプレートの accent か HUMAN_ACCENT）。null は中立 */
export type MemberAccent = TemplateAccent;
