// memory: 記憶の手帳（エージェントの刻印・エピソード・氷室を人間が見て直す）と、チャンネルの黒板。
export { ChannelBoardButton } from './components/ChannelBoardButton';
export type { ChannelBoardButtonProps } from './components/ChannelBoardButton';
export { MemoryLedgerDialog } from './components/MemoryLedgerDialog';
export type { MemoryLedgerDialogProps } from './components/MemoryLedgerDialog';
export type { BoardAuthor } from './model/board';
export type { LedgerChannel } from './model/ledger';
export { BOARD_LIMIT } from './model/limits';
export { closeMemoryLedger, openMemoryLedger, receiveMemoryChanged } from './store';
export type { LedgerTarget } from './store';
