import { describe, expect, it } from 'vitest';
import type { AgentTemplate } from '@/shared/types/domain';
import {
  changeRole,
  draftFromAgent,
  followsRoleTexts,
  offerRoleTexts,
  releaseRoleTexts,
  setRoleTextsFollowed,
} from './draft';
import { agentFixture, BACKENDS, TEMPLATES } from './fixtures.test-support';

const template = (id: string): AgentTemplate => {
  const found = TEMPLATES.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`テンプレート ${id} がありません`);
  return found;
};
const expert = template('expert');
const manager = template('manager');
const mine = { role: '設計レビューの担当', expertise: 'Rust と設計' };
const draft = { ...draftFromAgent(agentFixture(), BACKENDS), ...mine };

// 編集画面で肩書き（テンプレート）を選び直したときの担当・得意分野。チャンネルの役割は変わらない（左のサイドバーで変える）。
describe('肩書き（テンプレート）を選び直したあとの担当・得意分野', () => {
  it('肩書きを選び直しても、選ばなければ書いてある文面を保つ', () => {
    const changed = changeRole(draft, expert, TEMPLATES);
    expect(changed).toMatchObject(mine);
    const follow = offerRoleTexts(changed, expert);
    expect(follow).toEqual({ template: expert, kept: null });
    expect(follow && followsRoleTexts(changed, follow)).toBe(false);
  });

  it('すでに新しい肩書きの初期値と同じなら尋ねない', () => {
    const { role, expertise } = expert.defaults;
    expect(offerRoleTexts({ role: ` ${role} `, expertise }, expert)).toBeNull();
    expect(offerRoleTexts({ role, expertise: '設計' }, expert)).not.toBeNull();
  });

  it('担当の決まっていない肩書きには合わせない', () => {
    const blank = { ...expert, defaults: { ...expert.defaults, role: ' ', expertise: '' } };
    expect(offerRoleTexts(mine, blank)).toBeNull();
  });

  it('オンで新しい肩書きの初期値にし、オフで合わせる前の文面に戻す', () => {
    const follow = offerRoleTexts(draft, manager)!;
    const on = setRoleTextsFollowed(draft, follow, true);
    expect(on.draft).toMatchObject({ role: manager.defaults.role, expertise: manager.defaults.expertise });
    expect(on.draft.name).toBe(draft.name);
    expect(followsRoleTexts(on.draft, on.follow)).toBe(true);
    // もう一度オンにしても、合わせる前の文面を上書きしない
    expect(setRoleTextsFollowed(on.draft, on.follow, true)).toEqual(on);
    const off = setRoleTextsFollowed(on.draft, on.follow, false);
    expect(off.draft).toMatchObject(mine);
    expect(off.follow.kept).toBeNull();
  });

  it('得意分野の初期値が空の肩書きでは、得意分野を空にする', () => {
    const follow = offerRoleTexts(draft, expert)!;
    expect(setRoleTextsFollowed(draft, follow, true).draft).toMatchObject({
      role: expert.defaults.role,
      expertise: '',
    });
  });

  it('合わせたあとで書き換えた文面は、オフにしても別の肩書きへ変えても保つ', () => {
    const on = setRoleTextsFollowed(draft, offerRoleTexts(draft, manager)!, true);
    const edited = { ...on.draft, role: '進行と品質の担当' };
    expect(followsRoleTexts(edited, on.follow)).toBe(false);
    expect(setRoleTextsFollowed(edited, on.follow, false).draft.role).toBe('進行と品質の担当');
    expect(releaseRoleTexts(edited, on.follow)).toBe(edited);
    // 書き換えたあとでもう一度オンにすると、その文面を「合わせる前」として覚える
    const again = setRoleTextsFollowed(edited, on.follow, true);
    expect(again.follow.kept).toEqual({ role: '進行と品質の担当', expertise: manager.defaults.expertise });
  });

  it('合わせたまま別の肩書きへ変えるときは、先に合わせる前の文面へ戻す', () => {
    const on = setRoleTextsFollowed(draft, offerRoleTexts(draft, manager)!, true);
    const released = releaseRoleTexts(on.draft, on.follow);
    expect(released).toMatchObject(mine);
    expect(releaseRoleTexts(draft, null)).toBe(draft);
    expect(offerRoleTexts(released, expert)).toEqual({ template: expert, kept: null });
  });
});
