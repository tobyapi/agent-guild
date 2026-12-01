/** 文体の選択。auto は返答ごとの判断、off は基本の口調、fixed は styles を毎回すべて使う。 */
export interface VoiceSettings {
  mode: string;
  intensity: 'weak' | 'medium' | 'strong';
  /** fixed のときだけ: 毎回すべて使う文体（同梱カタログの id、選んだ順）。auto / off では送らない */
  styles?: string[];
}
