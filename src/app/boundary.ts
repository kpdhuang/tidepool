/**
 * 隐私边界：群里不接「打听别人私事」的话。
 * 只做模式判断，不读记忆；命中就交给策略层沉默。
 */
const SENSITIVE_PATTERNS: readonly RegExp[] = [
  /身份证|证件号|银行卡|密码|验证码/u,
  /手机号|电话号码|微信号/u,
  /住址|家庭地址|住哪|小区|门牌/u,
  /工资|收入|存款|余额/u,
  /定位|坐标|行程|航班|车次/u,
  /学校|公司名|单位/u,
];

export function hasSensitiveTopic(text: string): boolean {
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));
}

/** 有人让她「打听/说出」别人的私事。 */
export function asksAboutOthers(text: string): boolean {
  const asks = /(他|她|主人|你主人|群主).{0,6}(住|电话|手机|微信|身份证|工资|地址|在哪|公司|学校)/u;
  return asks.test(text) || hasSensitiveTopic(text);
}
