import type {
  AgentExpressions,
  AgentInput,
  AuditionScene,
  Expressiveness,
  ExpressionSlot,
  Message,
  PromptGauge,
} from '@/shared/types/domain';

type NoArgs = Record<never, never>;

/** 人格の確認（容量ゲージ・実声テスト）、全体設定「表現の豊かさ」、表情の差分、人間のリアクション */
export interface PersonaCommands {
  /** 編集中の設定でのシステムプロンプトの占有量（保存しない。agentId は編集中のエージェント。新規なら null） */
  measure_agent_prompt: { args: { input: AgentInput; agentId: string | null }; result: PromptGauge };
  /** 編集中の人格で、場面に合う一言を実際のモデルに言ってもらう（保存しない。最長2分） */
  test_agent_voice: { args: { input: AgentInput; scene: AuditionScene }; result: string };
  get_expressiveness: { args: NoArgs; result: Expressiveness };
  /** 次のエージェントの実行から反映する */
  set_expressiveness: { args: { level: Expressiveness }; result: null };
  get_agent_expressions: { args: { agentId: string }; result: AgentExpressions };
  /** 表情を1つ差し替える（image が null なら消す）。expressions-changed でも届く */
  set_agent_expression: {
    args: { agentId: string; slot: ExpressionSlot; image: string | null };
    result: AgentExpressions;
  };
  /** 画像を描けるバックエンド（frameGeneration）に表情シートを描いてもらい、切り出して入れ替える（最長10分） */
  generate_agent_expressions: { args: { agentId: string; backendId: string }; result: AgentExpressions };
  cancel_expression_generation: { args: NoArgs; result: null };
  /** 人間のリアクションを付ける・付け替える（emoji が null なら外す）。message-updated でも届く */
  react_to_message: { args: { messageId: string; emoji: string | null }; result: Message };
}
