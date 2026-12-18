// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import type { Agent } from '@/shared/types/domain';
import { newDraft } from '../../model/draft';
import type { AgentDraft, DraftUpdate } from '../../model/draft';
import { agentFixture } from '../../model/fixtures.test-support';
import { AutonomyFields } from './AutonomyFields';

function Editor({ agent }: { agent: Agent | null }) {
  const [draft, setDraft] = useState<AgentDraft>(() => ({ ...newDraft(undefined, [], 0), autonomyMode: 'activity' }));
  const update: DraftUpdate = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  return (
    <>
      <AutonomyFields agent={agent} channels={[]} draft={draft} update={update} errors={{}} touch={() => undefined} />
      <output>{draft.autonomyMode}</output>
    </>
  );
}

const radio = (name: RegExp) => screen.getByRole<HTMLInputElement>('radio', { name });
const runNow = () => screen.getByRole('button', { name: '今すぐ動いてもらう' });
const runNowHint = () => document.getElementById(runNow().getAttribute('aria-describedby') ?? '')?.textContent;

beforeEach(() => applyLanguage('ja'));
afterEach(cleanup);

describe('自発活動の動き方', () => {
  it('会話を見て動くか記憶の棚卸しかを選び、説明を動き方に合わせる', () => {
    render(<Editor agent={null} />);
    expect(screen.getByRole('group', { name: '動いたときにすること' })).toBeTruthy();
    expect(radio(/^会話を見て動く/).checked).toBe(true);
    expect(screen.getByText(/分ごとに、自分から調べものや提案をします。/)).toBeTruthy();
    fireEvent.click(radio(/^記憶の棚卸し/));
    expect(screen.getByRole('status').textContent).toBe('consolidate');
    expect(screen.getByText(/断片が 4 件以上たまり、新しい断片が増えたときに動きます。/)).toBeTruthy();
    expect(screen.getByText(/分ごとに、記憶の棚卸しが必要かを確かめます。/)).toBeTruthy();
    // 保存前のエージェントには「今すぐ動いてもらう」を出さない
    expect(screen.queryByRole('button', { name: '今すぐ動いてもらう' })).toBeNull();
  });

  it('今すぐ動いてもらうの添え書きは、保存してある動き方と選んでいる動き方で変える', () => {
    const view = render(<Editor agent={agentFixture({ autonomyMode: 'activity' })} />);
    expect(runNow().getAttribute('aria-describedby')).toBeNull();
    fireEvent.click(radio(/^記憶の棚卸し/));
    expect(runNowHint()).toMatch(/^「今すぐ動いてもらう」は保存してある設定で動きます。/);

    view.unmount();
    render(<Editor agent={agentFixture({ autonomyMode: 'consolidate' })} />);
    fireEvent.click(radio(/^記憶の棚卸し/));
    expect(runNowHint()).toBe('今すぐ動いてもらうには、まとめられる断片が 2 件以上必要です。');
  });
});
