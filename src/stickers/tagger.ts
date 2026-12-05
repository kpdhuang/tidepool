export interface TaggerInput {
  text?: string;
  description?: string;
}

export interface StickerTagger {
  tag(input: TaggerInput): Promise<string[]>;
}

const EMOTIONS: Array<[string, RegExp]> = [
  ['开心', /开心|笑|哈哈|乐|高兴|快乐/],
  ['搞笑', /搞笑|梗|草|离谱|绷不住|笑死/],
  ['无语', /无语|无奈|服了|麻了|沉默/],
  ['生气', /生气|怒|气死|火大/],
  ['可爱', /可爱|萌|软|乖/],
  ['震惊', /震惊|惊|居然|竟然|没想到/],
  ['累', /累|困|疲|加班/],
  ['得意', /得意|赢|稳|拿捏/],
  ['委屈', /委屈|难过|哭|伤心/],
];

const SCENES: Array<[string, RegExp]> = [
  ['工作', /工作|上班|老板|会议|代码|bug|调试/],
  ['学习', /学习|作业|考试|读书|上课/],
  ['吃饭', /吃饭|饭|吃|外卖|夜宵/],
  ['睡觉', /睡觉|睡|困|熬夜/],
  ['游戏', /游戏|打|开黑|上分/],
  ['摸鱼', /摸鱼|划水|偷懒/],
  ['群聊', /群|聊天|消息/],
];

const MEMES: Array<[string, RegExp]> = [
  ['猫', /猫|喵/],
  ['狗', /狗|汪/],
  ['鱼', /鱼|鲸/],
  ['熊猫', /熊猫|panda/i],
  ['表情包', /表情|sticker|meme|emoji/i],
];

function collect(text: string, table: Array<[string, RegExp]>): string[] {
  return table.filter(([, pattern]) => pattern.test(text)).map(([tag]) => tag);
}

/** 先用关键词打标签；以后可换模型 tagger，接口不变。 */
export class HeuristicTagger implements StickerTagger {
  async tag(input: TaggerInput): Promise<string[]> {
    const text = `${input.text ?? ''} ${input.description ?? ''}`.trim();
    if (text.length === 0) return ['普通'];
    const tags = [
      ...collect(text, EMOTIONS),
      ...collect(text, SCENES),
      ...collect(text, MEMES),
    ];
    const unique = [...new Set(tags)];
    return unique.length > 0 ? unique.slice(0, 8) : ['普通'];
  }
}
