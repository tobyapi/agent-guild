import { invoke } from '@/shared/api';
import type { AgentInput, AuditionScene, ExpressionSlot } from '@/shared/types/domain';

export const agentsApi = {
  create: (input: AgentInput) => invoke('create_agent', { input }),
  update: (id: string, input: AgentInput) => invoke('update_agent', { id, input }),
  remove: (id: string) => invoke('delete_agent', { id }),
  runAutonomous: (agentId: string) => invoke('run_autonomous', { agentId }),
  openWorkspace: (agentId: string) => invoke('open_agent_workspace', { agentId }),
  openUrl: (url: string) => invoke('open_url', { url }),
  /** 編集中の設定でのシステムプロンプトの占有量（保存しない。新規作成中は agentId が null） */
  measurePrompt: (input: AgentInput, agentId: string | null) => invoke('measure_agent_prompt', { input, agentId }),
  /** 編集中の人格で、場面に合う一言を実際のモデルに言ってもらう（保存しない） */
  testVoice: (input: AgentInput, scene: AuditionScene) => invoke('test_agent_voice', { input, scene }),
  expressions: (agentId: string) => invoke('get_agent_expressions', { agentId }),
  /** 表情を1つ差し替える（image が null なら消す） */
  setExpression: (agentId: string, slot: ExpressionSlot, image: string | null) =>
    invoke('set_agent_expression', { agentId, slot, image }),
  /** 画像を描けるバックエンドに表情の差分を描いてもらう（最長10分） */
  generateExpressions: (agentId: string, backendId: string) =>
    invoke('generate_agent_expressions', { agentId, backendId }),
  cancelExpressionGeneration: () => invoke('cancel_expression_generation'),
  /** 文字のファイルを保存先を選んで書き出す（保存したパス。取り消したら null。256KiB まで） */
  exportTextFile: (fileName: string, content: string) => invoke('export_text_file', { fileName, content }),
};
