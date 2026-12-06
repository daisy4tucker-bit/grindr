import { ChatMessage, Conversation } from '../types';

/**
 * Extracts or parses a numerical timestamp (epoch milliseconds) from a ChatMessage.
 * Prioritizes exact creation timestamp (createdAt or 13-digit epoch in ID),
 * then falls back to formatted time strings without allowing seeded past times
 * (e.g. "9:54 PM") to sort ahead of live messages arriving right now.
 */
export function getMessageTimestampScore(msg?: ChatMessage | null): number {
  if (!msg) return 0;

  // 1. Exact numeric createdAt timestamp
  if (typeof msg.createdAt === 'number' && msg.createdAt > 0) {
    return msg.createdAt;
  }

  // 2. Check if ID contains a valid 13-digit epoch timestamp (ms since epoch)
  if (msg.id) {
    const idMatch = msg.id.match(/(\d{13})/);
    if (idMatch) {
      const ts = parseInt(idMatch[1], 10);
      if (!isNaN(ts) && ts > 1600000000000) {
        return ts;
      }
    }
  }

  const raw = (msg.timestamp || '').trim();
  if (!raw) return 0;

  if (raw.toLowerCase() === 'just now') {
    return Date.now();
  }

  // 3. Parse 12-hour or 24-hour time e.g. "9:54 PM", "9:42 PM", "8:15 PM"
  const time12Match = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (time12Match) {
    let hours = parseInt(time12Match[1], 10);
    const minutes = parseInt(time12Match[2], 10);
    const seconds = time12Match[3] ? parseInt(time12Match[3], 10) : 0;
    const meridiem = time12Match[4]?.toLowerCase();

    if (meridiem === 'pm' && hours < 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;

    const d = new Date();
    d.setHours(hours, minutes, seconds, 0);
    // Seeded/past messages without an epoch ID cannot be in the future; shift to yesterday if > now
    if (d.getTime() > Date.now() + 60_000) {
      d.setDate(d.getDate() - 1);
    }
    return d.getTime();
  }

  // 4. Handle 'Yesterday'
  if (raw.toLowerCase().includes('yesterday')) {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    d.setHours(20, 0, 0, 0);
    return d.getTime();
  }

  // 5. Handle "X days ago" or "Xd ago"
  const daysAgoMatch = raw.match(/(\d+)\s*(?:d|days?)\s*ago/i);
  if (daysAgoMatch) {
    const days = parseInt(daysAgoMatch[1], 10);
    return Date.now() - days * 24 * 60 * 60 * 1000;
  }

  // 6. Try standard Date.parse
  const parsed = Date.parse(raw);
  if (!isNaN(parsed)) {
    return parsed;
  }

  return 0;
}

/**
 * Sorts messages chronologically (oldest first, newest last) by arrival time.
 */
export function sortMessagesByTime(messages: ChatMessage[]): ChatMessage[] {
  if (!Array.isArray(messages) || messages.length <= 1) return messages || [];

  const uniqueMap = new Map<string, ChatMessage>();
  for (const m of messages) {
    const textNorm = (m.text || '').trim().toLowerCase();
    const sender = m.senderId || 'unknown';
    const mediaKey = m.imageUrl || m.videoUrl || m.audioUrl || m.tapType || m.isLocation ? 'media' : '';
    const timeScore = Math.round(getMessageTimestampScore(m) / 20000); // 20-second window buckets
    const key = `${sender}__${textNorm}__${mediaKey}__${timeScore}`;

    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, m);
    } else {
      const existing = uniqueMap.get(key)!;
      if ((m.createdAt || 0) > (existing.createdAt || 0)) {
        uniqueMap.set(key, m);
      }
    }
  }

  const deduped = Array.from(uniqueMap.values());
  return deduped.sort((a, b) => {
    const diff = getMessageTimestampScore(a) - getMessageTimestampScore(b);
    return diff;
  });
}

/**
 * Calculates a recency timestamp score for a provider's conversation.
 * Returns -1 if the conversation has no messages (so it ranks after all active chats).
 */
export function getConversationRecencyScore(conv?: Conversation | null): number {
  if (!conv) return -1;
  const messages = Array.isArray(conv.messages) ? conv.messages : [];

  // Take the maximum timestamp across all messages in the conversation
  if (messages.length > 0) {
    let maxScore = 0;
    for (const m of messages) {
      const s = getMessageTimestampScore(m);
      if (s > maxScore) maxScore = s;
    }
    if (maxScore > 0) return maxScore;
  }

  // If lastMessage is populated with actual content
  if (
    conv.lastMessage &&
    (conv.lastMessage.text ||
      conv.lastMessage.tapType ||
      conv.lastMessage.imageUrl ||
      conv.lastMessage.videoUrl ||
      conv.lastMessage.isLocation)
  ) {
    const score = getMessageTimestampScore(conv.lastMessage);
    if (score > 0) return score;
    return 1;
  }

  return -1;
}
