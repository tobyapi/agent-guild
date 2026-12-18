// 編集中に役割を変えたあと、担当と得意分野も新しい役割の初期値に合わせるかの選択。純粋な関数。
// 何もしなければ書いてある文面を保つ。合わせたあとでオフに戻すと、合わせる前の文面に戻る。
import type { AgentTemplate } from '@/shared/types/domain';
import type { AgentDraft } from './draftTypes';

/** 担当と得意分野 */
export type RoleTexts = Pick<AgentDraft, 'role' | 'expertise'>;

export interface RoleFollow {
  /** 変えた先の役割 */
  template: AgentTemplate;
  /** 合わせる前の担当・得意分野（合わせていなければ null） */
  kept: RoleTexts | null;
}

const textsOf = ({ role, expertise }: RoleTexts): RoleTexts => ({ role, expertise });
const sameTexts = (a: RoleTexts, b: RoleTexts) =>
  a.role.trim() === b.role.trim() && a.expertise.trim() === b.expertise.trim();

/**
 * 役割を変えたときの問い。担当・得意分野がすでに新しい役割の初期値と同じか、
 * 合わせる先の担当が決まっていない役割なら尋ねない（null）
 */
export function offerRoleTexts(draft: RoleTexts, template: AgentTemplate): RoleFollow | null {
  if (template.defaults.role.trim() === '' || sameTexts(draft, template.defaults)) return null;
  return { template, kept: null };
}

/** いまの担当・得意分野が、その役割の初期値に合わせた状態か（合わせたあとで書き換えていれば false） */
export function followsRoleTexts(draft: RoleTexts, follow: RoleFollow): boolean {
  return follow.kept !== null && sameTexts(draft, follow.template.defaults);
}

/** 前の役割に合わせていた担当・得意分野を、合わせる前の文面に戻す（次の役割へ変える前に使う） */
export function releaseRoleTexts<T extends RoleTexts>(draft: T, follow: RoleFollow | null): T {
  return follow?.kept && followsRoleTexts(draft, follow) ? { ...draft, ...follow.kept } : draft;
}

/** 選択の切り替え。オンで新しい役割の初期値にし、オフで合わせる前の文面に戻す */
export function setRoleTextsFollowed<T extends RoleTexts>(
  draft: T,
  follow: RoleFollow,
  on: boolean,
): { draft: T; follow: RoleFollow } {
  if (on) {
    if (followsRoleTexts(draft, follow)) return { draft, follow };
    return { draft: { ...draft, ...textsOf(follow.template.defaults) }, follow: { ...follow, kept: textsOf(draft) } };
  }
  return { draft: releaseRoleTexts(draft, follow), follow: { ...follow, kept: null } };
}
