import { describe, expect, it } from 'vitest';
import type { Channel } from '@/shared/types/domain';
import {
  channelErrorField,
  cleanChannelName,
  resolveActiveChannel,
  validateChannelDraft,
  workingSummary,
} from './channels';
import type { ChannelDraft } from './channels';

const channel = (id: string, memberIds: string[] = ['me']): Channel => ({
  id,
  name: id,
  topic: '',
  icon: '',
  isLobby: false,
  memberIds,
  createdAt: 0,
  roles: [],
});

describe('resolveActiveChannel', () => {
  it('今のチャンネルが残っていればそれ、なければ先頭', () => {
    const channels = [channel('a'), channel('b')];
    expect(resolveActiveChannel(channels, 'b')).toBe('b');
    expect(resolveActiveChannel(channels, 'gone')).toBe('a');
    expect(resolveActiveChannel([], 'a')).toBeNull();
  });
});

describe('workingSummary', () => {
  it('作業中の名前と待機数をまとめる', () => {
    expect(workingSummary(['ハル'], 0)).toBe('ハル が作業中');
    expect(workingSummary(['ハル', 'ギア'], 1)).toBe('ハル、ギア が作業中 · 待機 1');
    expect(workingSummary(['ハル', 'ギア', 'ソラ'], 0)).toBe('ハル ほか 2 人が作業中');
    expect(workingSummary([], 2)).toBe('待機 2');
  });
});

const draft = (fields: Partial<ChannelDraft>): ChannelDraft => ({
  name: '',
  topic: '',
  icon: '',
  memberIds: [],
  ...fields,
});

describe('validateChannelDraft', () => {
  it('名前は必須（先頭の # は外して数える）', () => {
    expect(cleanChannelName('  #企画 ')).toBe('企画');
    expect(validateChannelDraft(draft({ name: '#', topic: '' }))).toEqual({
      name: 'チャンネル名を入力してください',
    });
    expect(validateChannelDraft(draft({ name: '企画', topic: '新しい企画' }))).toEqual({});
    expect(cleanChannelName('＃企画')).toBe('企画');
  });

  it('名前は40文字・話題は200文字まで（サーバと同じ上限）', () => {
    expect(validateChannelDraft(draft({ name: 'あ'.repeat(40), topic: 'い'.repeat(200) }))).toEqual({});
    expect(validateChannelDraft(draft({ name: 'あ'.repeat(41), topic: 'い'.repeat(201) }))).toEqual({
      name: 'チャンネル名は40文字以内にしてください',
      topic: '話題は200文字以内にしてください',
    });
  });

  it('アイコンは空か絵文字1つ', () => {
    expect(validateChannelDraft(draft({ name: '企画', icon: '🎨' }))).toEqual({});
    expect(validateChannelDraft(draft({ name: '企画', icon: '🎨🧪' }))).toEqual({
      icon: 'アイコンは絵文字1つにしてください',
    });
  });
});

describe('channelErrorField', () => {
  it('保存のエラーの field を名前・話題の入力に結びつける', () => {
    expect(channelErrorField('name')).toBe('name');
    expect(channelErrorField('topic')).toBe('topic');
    expect(channelErrorField('icon')).toBe('icon');
    expect(channelErrorField(null)).toBeNull();
    expect(channelErrorField('memberIds')).toBeNull();
  });
});
