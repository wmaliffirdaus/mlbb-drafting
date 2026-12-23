import { Reader, type Answer, type Heroes } from './reader';

export type Ask = { heroes: Heroes } | { jpeg: string; /** Also look for the loading screen. */ names: boolean };
export type Reply = Answer | { failed: string };
let reader: Reader | null = null;
addEventListener('message', async (e: MessageEvent<Ask>) => {
  if ('heroes' in e.data) { reader = new Reader(e.data.heroes); return; }
  let reply: Reply; try { reply = await reader!.read(e.data.jpeg, e.data.names); } catch (err) { reply = { failed: String(err) }; }
  postMessage(reply);
});
