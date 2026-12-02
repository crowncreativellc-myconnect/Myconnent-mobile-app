import { supabase, realtimeChannel, closeRealtimeChannel } from '../lib/supabase';
import type { FeedbackChannel, FeedbackMessage } from '../types';

interface MessageRow {
  id: string;
  shout_id: string;
  sender_id: string | null;
  body: string;
  is_system_message: boolean;
  created_at: string;
}

interface ChannelRow {
  id: string;
  shout_id: string;
  participant_ids: string[];
  is_active: boolean;
  points_awarded: boolean;
  created_at: string;
}

function rowToMessage(row: MessageRow): FeedbackMessage {
  return row;
}

export function useFeedbackChannel() {
  async function fetchChannel(shoutId: string): Promise<FeedbackChannel | null> {
    try {
      const { data: channelData, error: channelError } = await supabase
        .from('feedback_channels')
        .select('*')
        .eq('shout_id', shoutId)
        .maybeSingle();

      if (channelError) throw new Error(channelError.message);
      if (!channelData) return null;

      const { data: messagesData, error: messagesError } = await supabase
        .from('feedback_messages')
        .select('*')
        .eq('shout_id', shoutId)
        .order('created_at', { ascending: true });

      if (messagesError) throw new Error(messagesError.message);

      const channel = channelData as ChannelRow;
      return {
        ...channel,
        messages: (messagesData as MessageRow[]).map(rowToMessage),
      };
    } catch (err) {
      console.error('[useFeedbackChannel] fetchChannel:', err instanceof Error ? err.message : err);
      return null;
    }
  }

  async function sendMessage(shoutId: string, body: string): Promise<void> {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) throw new Error('Not authenticated');

      const { error } = await supabase.from('feedback_messages').insert({
        shout_id: shoutId,
        sender_id: user.id,
        body: body.trim(),
        is_system_message: false,
      });

      if (error) throw new Error(error.message);
    } catch (err) {
      console.error('[useFeedbackChannel] sendMessage:', err instanceof Error ? err.message : err);
      throw err;
    }
  }

  function subscribeToMessages(
    shoutId: string,
    callback: (message: FeedbackMessage) => void,
  ): () => void {
    const channel = realtimeChannel(`feedback_messages:${shoutId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'feedback_messages',
          filter: `shout_id=eq.${shoutId}`,
        },
        (payload) => callback(rowToMessage(payload.new as MessageRow)),
      )
      .subscribe();

    return () => {
      closeRealtimeChannel(channel);
    };
  }

  /**
   * "Mark Complete": closes the channel and awards Konnect Points to both
   * participants, once. Done server-side by complete_feedback_channel()
   * because the app can't (and mustn't) write points or other users' rows.
   * Resolves to true if this call awarded the points, false if they had
   * already been awarded.
   */
  async function closeChannel(shoutId: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('complete_feedback_channel', { p_shout_id: shoutId });
    if (error) {
      console.error('[useFeedbackChannel] closeChannel:', error.message);
      throw new Error(error.message);
    }
    return data === true;
  }

  return { fetchChannel, sendMessage, subscribeToMessages, closeChannel };
}
