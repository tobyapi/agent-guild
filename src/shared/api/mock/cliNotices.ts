// CLI の更新ボタンのお知らせの文面。Rust の guild-domain（conversation/notices/cli.rs）と同じで、
// contracts/behavior/notices.json で両方を検査する（notices.ts と同じ決まり）。
import { currentLanguage } from '@/shared/i18n';

/** 更新できたとき */
export const cliUpdated = (cli: string, before: string, after: string, language = currentLanguage()) =>
  ({
    ja: `${cli} を更新しました（${before} → ${after}）`,
    en: `Updated ${cli} (${before} → ${after}).`,
    'zh-Hans': `已更新 ${cli}（${before} → ${after}）。`,
    'zh-Hant': `已更新 ${cli}（${before} → ${after}）。`,
    ko: `${cli}을(를) 업데이트했습니다(${before} → ${after}).`,
  })[language];

/** すでに最新だったとき */
export const cliLatest = (cli: string, version: string, language = currentLanguage()) =>
  ({
    ja: `${cli} はすでに最新です（${version}）`,
    en: `${cli} is already up to date (${version}).`,
    'zh-Hans': `${cli} 已是最新版本（${version}）。`,
    'zh-Hant': `${cli} 已是最新版本（${version}）。`,
    ko: `${cli}은(는) 이미 최신 버전입니다(${version}).`,
  })[language];

/** 更新できなかったとき */
export const cliUpdateFailed = (cli: string, reason: string, language = currentLanguage()) =>
  ({
    ja: `${cli} を更新できませんでした: ${reason}`,
    en: `Could not update ${cli}: ${reason}`,
    'zh-Hans': `无法更新 ${cli}：${reason}`,
    'zh-Hant': `無法更新 ${cli}：${reason}`,
    ko: `${cli}을(를) 업데이트할 수 없습니다: ${reason}`,
  })[language];

/** 使っているエージェントがいるので始めなかったとき（チャットには残さない） */
export const cliInUse = (cli: string, language = currentLanguage()) =>
  ({
    ja: `${cli} を使っているエージェントが作業中なので、更新を始めませんでした。終わってからもう一度押してください`,
    en: `An agent using ${cli} is working, so the update was not started. Press again when it finishes.`,
    'zh-Hans': `有智能体正在使用 ${cli} 工作，因此未开始更新。请等其完成后再按一次。`,
    'zh-Hant': `有代理人正在使用 ${cli} 工作，因此未開始更新。請等其完成後再按一次。`,
    ko: `${cli}을(를) 사용하는 에이전트가 작업 중이라 업데이트를 시작하지 않았습니다. 끝난 뒤 다시 눌러 주세요.`,
  })[language];

/** ほかの更新が進んでいるとき（チャットには残さない） */
export const cliUpdating = (language = currentLanguage()) =>
  ({
    ja: `ほかの更新が進んでいます。終わるまでお待ちください`,
    en: `Another update is in progress. Wait until it finishes.`,
    'zh-Hans': `另一个更新正在进行，请等待其完成。`,
    'zh-Hant': `另一個更新正在進行，請等待其完成。`,
    ko: `다른 업데이트가 진행 중입니다. 끝날 때까지 기다려 주세요.`,
  })[language];
