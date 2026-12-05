/** 时间端口：测试可注入固定时间，避免依赖真实时钟。 */
export interface ClockPort {
  now(): Date;
}
