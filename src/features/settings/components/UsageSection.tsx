import { useActiveAgents } from '@/features/agents';
import { QuotaList } from '@/features/runtime';

/** 使用量と残量: AI のログインごとの利用枠（同じログインのエージェントは人数を添えて1行にまとめる） */
export function UsageSection() {
  const agents = useActiveAgents();
  return <QuotaList agentBackends={agents.map((agent) => agent.backend)} />;
}
