const ACTION_KEYS = ['A', 'B', 'C'] as const;
const ADVANCE_BUTTON_NAME = '推进';

type ActionKey = (typeof ACTION_KEYS)[number];
type ActionOptions = Partial<Record<ActionKey, string>>;

function parseActionOptionsFromStatusBlock(statusBlock: string): ActionOptions {
  const options: ActionOptions = {};
  const bullets: ActionOptions = {};
  let bulletIndex = 0;
  let currentKey: ActionKey | undefined;
  let target = options;

  const area = statusBlock.split(/【\s*行动选项\s*】/).at(-1);
  if (!area || area === statusBlock) return {};

  const body = area.split(/<\/(?:details|StatusBlocks?)\s*>/i, 1)[0];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/╘|^【|^```/.test(line)) break;
    if (/^TIPS\b/i.test(line) || line.includes('════')) {
      if (currentKey) break;
      continue;
    }

    const bullet = line.match(/^[-－]\s*(.+)$/);
    const mark = (bullet?.[1] ?? line).match(/^([a-z]|\d+)\s*[.．、:：)）]\s*(.*)$/i);
    if (mark) {
      const label = mark[1].toUpperCase();
      currentKey = ACTION_KEYS.find((key, index) => label === key || label === String(index + 1));
      if (!currentKey) break;
      target = options;
      target[currentKey] = mark[2];
    } else if (bullet) {
      currentKey = ACTION_KEYS[bulletIndex++];
      if (!currentKey) break;
      target = bullets;
      target[currentKey] = bullet[1];
    } else if (currentKey) {
      target[currentKey] = [target[currentKey], line].filter(Boolean).join(' ');
    }
  }

  return hasActionOptions(options) ? options : bullets;
}

function hasActionOptions(options: ActionOptions): boolean {
  return ACTION_KEYS.some(key => Boolean(options[key]));
}

export function parseActionOptions(message: string): ActionOptions {
  const statusBlocks = [...message.matchAll(/<StatusBlocks?\b[^>]*>([\s\S]*?)(?:<\/StatusBlocks?>|$)/gi)].map(
    match => match[1],
  );

  for (const statusBlock of statusBlocks.reverse()) {
    const options = parseActionOptionsFromStatusBlock(statusBlock);
    if (hasActionOptions(options)) {
      return options;
    }
  }

  return parseActionOptionsFromStatusBlock(message);
}

function getLatestActionOptions(): ActionOptions {
  const batchSize = 10;
  for (let end = getLastMessageId(); end >= 0; end -= batchSize) {
    const start = Math.max(0, end - batchSize + 1);
    const latest = getChatMessages(`${start}-${end}`, { role: 'assistant', hide_state: 'unhidden' }).at(-1);
    if (latest) return parseActionOptions(latest.message);
  }
  return {};
}

async function sendAction(key: ActionKey): Promise<void> {
  const option = getLatestActionOptions()[key];

  if (!option) {
    toastr.warning(`未找到 ${key} 行动选项`);
    return;
  }

  await createChatMessages([{ role: 'user', message: option }]);
  await triggerSlash('/trigger await=true');
}

function init(): void {
  const buttons = [...ACTION_KEYS, ADVANCE_BUTTON_NAME] as const;
  replaceScriptButtons(buttons.map(name => ({ name, visible: true })));

  let busy = false;
  for (const name of buttons) {
    eventOn(
      getButtonEvent(name),
      errorCatched(async () => {
        if (busy) return;
        busy = true;
        try {
          if (name === ADVANCE_BUTTON_NAME) {
            await triggerSlash('/continue await=true');
          } else {
            await sendAction(name);
          }
        } finally {
          busy = false;
        }
      }),
    );
  }
}

$(() => {
  errorCatched(init)();
});
