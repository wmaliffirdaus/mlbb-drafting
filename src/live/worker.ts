import { Reader, type Answer, type Heroes } from './reader';

export type Ask = { heroes: Heroes } | { jpeg: string };
export type Reply = Answer | { failed: string };
let reader: Reader | null = null;
addEventListener('message', async (e: MessageEvent<Ask>) => {
  if ('heroes' in e.data) { reader = new Reader(e.data.heroes); return; }
  let reply: Reply; try { reply = await reader!.read(e.data.jpeg); } catch (err) { reply = { failed: String(err) }; }
  postMessage(reply);
});
