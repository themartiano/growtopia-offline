export const HOWLER_ID = 4344;
export const isHowlerItem = item => item?.id === HOWLER_ID && item.type === 93;
export function sanitizeHowlerExtra(value = {}) {
  return { kind: 'howler',
    intervalSeconds: Number.isInteger(value?.intervalSeconds) && value.intervalSeconds >= 2 && value.intervalSeconds <= 20 ? value.intervalSeconds : 10,
    speed: Number.isInteger(value?.speed) && value.speed >= 10 && value.speed <= 255 ? value.speed : 100 };
}
// Native discriminator 52 skips its six server-only setting bytes in network
// mode. Sending them would misalign every following tile in the stock client.
export const serializeHowlerExtra = () => Buffer.from([52]);
