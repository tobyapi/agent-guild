// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { TEMPLATES } from '../../model/fixtures.test-support';
import { applyAgentsSnapshot } from '../../store';
import { TemplatePicker } from './TemplatePicker';

const manager = TEMPLATES.find((template) => template.label === 'マネージャー')!;
const props = { templateId: manager.id, replaced: false, onTemplate: vi.fn(), onPreset: vi.fn() };
const switchName = '担当と得意分野も「マネージャー」に合わせる';

beforeEach(() => {
  applyLanguage('ja');
  applyAgentsSnapshot([], TEMPLATES);
});
afterEach(() => {
  cleanup();
  applyAgentsSnapshot([], []);
});

describe('役割を変えたあとの担当と得意分野', () => {
  it('編集中に尋ねるときだけ、合わせるかの切り替えを出す（既定はオフ）', () => {
    const onRoleTexts = vi.fn();
    const follow = { template: manager, kept: null };
    const view = render(<TemplatePicker {...props} editing roleFollow={follow} onRoleTexts={onRoleTexts} />);
    const toggle = screen.getByRole('switch', { name: switchName });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/^担当を「目的と完成条件を整理し/)).toBeTruthy();
    fireEvent.click(toggle);
    expect(onRoleTexts).toHaveBeenCalledWith(true);

    view.rerender(<TemplatePicker {...props} editing roleFollow={null} onRoleTexts={onRoleTexts} />);
    expect(screen.queryByRole('switch', { name: switchName })).toBeNull();
    view.rerender(<TemplatePicker {...props} editing={false} roleFollow={follow} onRoleTexts={onRoleTexts} />);
    expect(screen.queryByRole('switch', { name: switchName })).toBeNull();
  });
});
