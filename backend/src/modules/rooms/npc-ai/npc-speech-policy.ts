/**
 * Regra fixa das falas automáticas. Ela fica no servidor para não poder ser
 * aumentada pelo navegador ou por uma mensagem WebSocket modificada.
 */
export const NPC_SPEECH_MAX_CHARACTERS = 100;

export function limitNpcSpeech(value: unknown): string {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  const characters = Array.from(text);
  if (characters.length <= NPC_SPEECH_MAX_CHARACTERS) return text;
  return `${characters.slice(0, NPC_SPEECH_MAX_CHARACTERS - 1).join('').trimEnd()}…`;
}
