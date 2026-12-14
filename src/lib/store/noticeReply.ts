// The current notice may accept a station through the normal chat composer.
let reply: ((text: string) => boolean) | undefined;

export function onNoticeReply(handler: (text: string) => boolean) {
  reply = handler;
  return () => { if (reply === handler) reply = undefined; };
}

export function sendNoticeReply(text: string) {
  return reply?.(text) ?? false;
}
